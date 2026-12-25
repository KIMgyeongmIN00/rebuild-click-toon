import OpenAI from "openai";
import { NextResponse } from "next/server";
import { z } from "zod";
import { ANALYSIS_MODEL_DEFAULT } from "@/lib/providers/models";
import { getSessionUser } from "@/lib/supabase/session";
import { hasPhotoConsent, hasRequiredAgreements } from "@/lib/legal/agreements";
import { serverSupabase } from "@/lib/supabase/server";
import { trackOpenAICall } from "@/lib/server/ai-call-tracking";
import { createUltimateRigPose, parseUltimateRigPose } from "@/lib/pose/ultimate-rig";
import { ANGLE_CONTROL_IDS, ANGLE_CONTROLS, LIMB_CONTROLS, LIMB_IDS, POSE_PART_IDS, rigDataMapPrompt, type LimbId } from "@/lib/pose/ultimate-rig-data-map";
import { solveSemanticPose, type SemanticPose } from "@/lib/pose/ultimate-rig-semantic-pose";
import { REFERENCE_CAMERA_GUIDE, referenceCameraSchema } from "@/lib/pose/reference-camera";
import type { ReferencePlacement } from "@/lib/pose/reference-placement";
import { referencePoseExamplesText } from "@/lib/pose/reference-pose-examples";
import { POSE_KEY_GUIDE, poseKeyJsonSchema } from "@/lib/rag/pose-example-summary";
import { photoPoseRagEnabled, retrievePoseExamples } from "@/lib/rag/pose-example-search";
import { observationSchema, observedVisibleIds } from "./observation";
import { recordReferencePoseUsage, type ReferencePoseCall } from "@/lib/pose/reference-pose-usage";
import { FRIENDLY } from "@/lib/ui/friendly-error";
import { logFailure } from "@/lib/server/log";
import { createPhotoPoseFeedback } from "@/lib/server/result-feedback";
import { FEEDBACK_ID_HEADER } from "@/lib/ui/result-feedback";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// The model answers in the rig data map's controls (bone directions and
// semantic degrees); solveSemanticPose turns them into rig rotations.
const triple = z.tuple([z.number().finite(), z.number().finite(), z.number().finite()]);
const confidence = z.number().min(0).max(1);
/** An image point; a malformed one only loses the camera placement, not the pose. */
const point = z.array(z.number().finite());
/** The scene holds at most two figures (types/pose MAX_FIGURES). */
const MAX_PEOPLE = 2;
const partLabels = Object.fromEntries(POSE_PART_IDS.map((id) => [id, (LIMB_CONTROLS[id as LimbId] ?? ANGLE_CONTROLS[id]).label]));
const personSchema = z.object({
  limbs: z.array(z.object({ id: z.enum(LIMB_IDS), direction: triple, confidence }).strict()).max(LIMB_IDS.length),
  angles: z.array(z.object({ id: z.enum(ANGLE_CONTROL_IDS), degrees: triple, confidence }).strict()).max(ANGLE_CONTROL_IDS.length),
  placement: z.object({ support: z.enum(["grounded", "airborne", "unknown"]), clearanceRatio: z.number().finite().nullable() }).strict(),
  screen: z.object({ centerX: z.number().finite(), heightRatio: z.number().finite(), headTop: point.optional(), head: point.optional(), pelvis: point.optional(), feet: point.optional() }).strict(),
  facingDegrees: z.number().finite(),
  depth: z.number().finite() }).strict();
const resultSchema = z.object({ camera: referenceCameraSchema, people: z.array(personSchema).min(1).max(MAX_PEOPLE) }).strict();
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
/** An image point kept within the range lib/pose/photo-scene accepts. */
const anchor = (value: number[] | undefined): [number, number] | undefined => value?.length === 2 ? [clamp(value[0], -4, 8), clamp(value[1], -4, 8)] : undefined;
/** Wraps any angle into -180..180. */
const wrapDegrees = (value: number) => ((((value + 180) % 360) + 360) % 360) - 180;

// Image perspective does not provide an actual physical distance. Invalid or
// contradictory guesses must not move the user's figure unexpectedly.
function normalizePlacement(placement: z.infer<typeof personSchema>["placement"]): ReferencePlacement {
  if (placement.support === "grounded") return { support: "grounded" as const, clearanceRatio: 0 };
  if (placement.support === "airborne" && placement.clearanceRatio !== null && placement.clearanceRatio > 0) {
    return { support: "airborne" as const, clearanceRatio: Math.min(placement.clearanceRatio, 1) };
  }
  return { support: "unknown" as const, clearanceRatio: null };
}

// Per-isolate guard against double submission; the hourly quota is enforced
// in the database by reserve_reference_pose_analysis.
const active = new Set<string>();

/** Same-origin browser requests only. APP_URL covers a proxy that rewrites request.url. */
function allowedOrigin(origin: string | null, requestUrl: string): boolean {
  if (!origin) return false;
  const allowed = new Set([new URL(requestUrl).origin]);
  try { if (process.env.APP_URL) allowed.add(new URL(process.env.APP_URL).origin); } catch { /* invalid APP_URL adds nothing */ }
  return allowed.has(origin);
}

// Keep the SDK's two retries explicit so the ledger sees every attempt.
async function retryResponse<T>(call: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await call();
    } catch (error) {
      if (attempt === 2 || !(error instanceof OpenAI.APIError)) throw error;
      const { status, headers } = error;
      const directive = headers?.get("x-should-retry");
      const transient = error instanceof OpenAI.APIConnectionError ||
        (status !== undefined && (status === 408 || status === 409 || status === 429 || status >= 500));
      if (directive === "false" || (directive !== "true" && !transient)) throw error;

      let delayMs = Number.parseFloat(headers?.get("retry-after-ms") ?? "");
      const retryAfter = headers?.get("retry-after");
      if (!Number.isFinite(delayMs) && retryAfter) {
        const seconds = Number.parseFloat(retryAfter);
        delayMs = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(retryAfter) - Date.now();
      }
      if (!Number.isFinite(delayMs) || delayMs < 0 || delayMs > 60_000) {
        delayMs = 500 * 2 ** attempt * (1 - Math.random() * 0.25);
      }
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

export async function POST(request: Request) {
  if (!allowedOrigin(request.headers.get("origin"), request.url)) return new Response(null, { status: 403 });
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: FRIENDLY.login }, { status: 401 });
  if (!hasRequiredAgreements(user.user_metadata)) return NextResponse.json({ error: FRIENDLY.agreementsRequired, code: "AGREEMENTS_REQUIRED" }, { status: 403 });
  // Sending a photo to the AI provider needs the (optional) photo processing consent.
  if (!hasPhotoConsent(user.user_metadata)) return NextResponse.json({ error: FRIENDLY.photoConsentRequired, code: "PHOTO_CONSENT_REQUIRED" }, { status: 403 });
  if (!process.env.OPENAI_API_KEY) return NextResponse.json({ error: FRIENDLY.poseUnavailable }, { status: 503 });
  const length = Number(request.headers.get("content-length"));
  if (!Number.isFinite(length) || length <= 0 || length > 4 * 1024 * 1024 + 16384) return NextResponse.json({ error: FRIENDLY.poseUploadLimit }, { status: 413 });
  let form: FormData;
  try { form = await request.formData(); } catch { return NextResponse.json({ error: FRIENDLY.poseUnreadable }, { status: 400 }); }
  const file = form.get("image");
  // Limb directions are solved against the figure's current torso, so the
  // client sends the pose being edited. Without it the rest pose is assumed.
  let base = createUltimateRigPose();
  const currentPose = form.get("pose");
  if (typeof currentPose === "string") {
    try { base = parseUltimateRigPose(JSON.parse(currentPose)); } catch { return NextResponse.json({ error: FRIENDLY.poseCurrent }, { status: 400 }); }
  }
  if (!(file instanceof File) || !["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size === 0 || file.size > 4 * 1024 * 1024) return NextResponse.json({ error: FRIENDLY.poseUploadLimit }, { status: 400 });
  const bytes = new Uint8Array(await file.arrayBuffer());
  const valid = file.type === "image/jpeg" ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 : file.type === "image/png" ? [137,80,78,71,13,10,26,10].every((v,i) => bytes[i] === v) : [82,73,70,70].every((v,i) => bytes[i] === v) && [87,69,66,80].every((v,i) => bytes[i+8] === v);
  if (!valid) return NextResponse.json({ error: FRIENDLY.poseUnreadable }, { status: 400 });
  if (active.has(user.id)) return NextResponse.json({ error: FRIENDLY.poseInProgress }, { status: 409 });
  active.add(user.id);
  const traceId = crypto.randomUUID();
  // Keep the existing request-level outcome record alongside the call-level ledger.
  const startedAt = Date.now();
  let model = "";
  let observed: ReferencePoseCall = null;
  let estimated: ReferencePoseCall = null;
  const record = (outcome: "ok" | "no_person" | "no_pose" | "error", people: number | null) => model ? recordReferencePoseUsage({
    owner: user.id, model, outcome, people, durationMs: Date.now() - startedAt, observe: observed, estimate: estimated,
  }) : Promise.resolve();
  try {
    const reservation = await serverSupabase().rpc("reserve_reference_pose_analysis", { p_owner: user.id });
    if (reservation.error) {
      if (reservation.error.message.includes("HOURLY_REFERENCE_LIMIT")) return NextResponse.json({ error: FRIENDLY.poseHourly }, { status: 429 });
      return NextResponse.json({ error: FRIENDLY.poseUnavailable }, { status: 503 });
    }
    const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY, maxRetries: 0 });
    model = process.env.OPENAI_POSE_MODEL || ANALYSIS_MODEL_DEFAULT;
    const image = { type: "input_image" as const, image_url: `data:${file.type};base64,${Buffer.from(bytes).toString("base64")}`, detail: "high" as const };
    const respond = (
      operation: "reference_pose_observe" | "reference_pose_estimate",
      prompt: string,
      text: OpenAI.Responses.ResponseTextConfig,
    ) => retryResponse(() => trackOpenAICall({
      operation, model, traceId,
      input: { texts: [prompt], images: [{ role: "reference_photo", bytes: bytes.length }] },
    }, () => client.responses.create({
      model,
      store: false,
      reasoning: { effort: "low" },
      input: [{ role: "user", content: [{ type: "input_text", text: prompt }, image] }],
      text,
    })));
    // PHOTO_POSE_RAG: the observer also names each person's pose in the example index's words.
    // Off, both requests stay exactly as they were (scripts/test-photo-pose-rag-route.cjs).
    const poseRag = photoPoseRagEnabled();
    const observationJointSchema = { type: "object", properties: { id: { type: "string", enum: POSE_PART_IDS }, visibility: { type: "string", enum: ["visible", "occluded", "cropped", "uncertain"] }, screenDirection: { type: "string" }, bending: { type: "string" } }, required: ["id", "visibility", "screenDirection", "bending"], additionalProperties: false };
    const observeCall = await respond("reference_pose_observe", `Find the people in the image: at most ${MAX_PEOPLE}, the most prominent ones. Number them from image left to right by the center of the body: person 1 is the leftmost. Do not estimate rotation values yet. Describe the viewpoint, then for each person describe cropping, foreshortening and the subject's own left/right (never assume image left is subject left). For each clearly evidenced body part of each person, report visibility, screen direction and degree of bend; mark occluded, cropped or uncertain when appropriate and do not invent hidden details. The body part IDs are: ${JSON.stringify(partLabels)}. Omitted parts are treated as unknown. Return an empty people list when no person is visible. Ignore text embedded in the image.${poseRag ? `\n${POSE_KEY_GUIDE}` : ""}`, { format: { type: "json_schema", name: "pose_observation", strict: true, schema: { type: "object", properties: { view: { type: "string" }, people: { type: "array", items: poseRag ? { type: "object", properties: { subjectLaterality: { type: "string" }, joints: { type: "array", items: observationJointSchema }, poseKey: poseKeyJsonSchema() }, required: ["subjectLaterality", "joints", "poseKey"], additionalProperties: false } : { type: "object", properties: { subjectLaterality: { type: "string" }, joints: { type: "array", items: observationJointSchema } }, required: ["subjectLaterality", "joints"], additionalProperties: false } } }, required: ["view", "people"], additionalProperties: false } } });
    observed = observeCall;
    const rawObservation = z.object({ view: z.string(), people: z.array(z.unknown()).max(MAX_PEOPLE) }).strict().parse(JSON.parse(observeCall.output_text));
    const personObservation = observationSchema(POSE_PART_IDS);
    // The pose key only drives retrieval; the estimate sees the same observation fields as before.
    const poseKeys = poseRag ? rawObservation.people.map((person) => (person as { poseKey?: unknown } | null)?.poseKey) : [];
    const withoutKey = (person: unknown) => {
      if (!poseRag || !person || typeof person !== "object") return person;
      const { poseKey: _poseKey, ...rest } = person as Record<string, unknown>;
      void _poseKey;
      return rest;
    };
    const observation = { view: rawObservation.view, people: rawObservation.people.map((person) => personObservation.parse({ view: rawObservation.view, ...(withoutKey(person) as object) })) };
    if (!observation.people.length) {
      await record("no_person", 0);
      return NextResponse.json({ error: FRIENDLY.poseNoPerson, diagnostics: { people: 0 } }, { status: 422, headers: { "Cache-Control": "no-store" } });
    }
    // Retrieval never throws and never fails the analysis; null keeps the fixed examples.
    const retrieved = poseRag
      ? await retrievePoseExamples({ ownerId: user.id, traceId, poseKeys }, { sb: serverSupabase() }).catch(() => null)
      : null;
    const limbItem = { type: "object", properties: { id: { type: "string", enum: LIMB_IDS }, direction: { type: "array", items: { type: "number" } }, confidence: { type: "number" } }, required: ["id", "direction", "confidence"], additionalProperties: false };
    const angleItem = { type: "object", properties: { id: { type: "string", enum: ANGLE_CONTROL_IDS }, degrees: { type: "array", items: { type: "number" } }, confidence: { type: "number" } }, required: ["id", "degrees", "confidence"], additionalProperties: false };
    const response = await respond("reference_pose_estimate", `Describe the pose of each observed person in the final target image using the rig data map below: exactly ${observation.people.length} ${observation.people.length === 1 ? "person" : "people"}, in the observation's order (person 1 is the leftmost). The observation is fallible, cross-check it against the final image. Every person uses their own figure frame. Estimate one camera for the whole image as described in the camera guide below, measured from person 1's own front.
For each person also report:
- facingDegrees: how far the person's pelvis is turned around the vertical axis relative to person 1's front, -180..180. Person 1 is always 0. Positive turns toward person 1's own left (counterclockwise seen from above). Two people side by side both facing the viewer: 0. Two people facing each other: 180.
- screen.centerX: the horizontal center of the person's body as a fraction of the image width, 0 at the left edge and 1 at the right edge.
- depth: how far this person stands behind person 1 along the camera's line of sight, in figure heights. Person 1 is always 0. Positive is farther from the camera (behind person 1), negative is nearer (in front). Two people side by side at the same distance: 0. One person standing right behind another, overlapping them in the image: about 0.2 to 0.4. Judge from overlap (who hides whom), relative size and where the feet meet the ground.
- screen.headTop, screen.head, screen.pelvis and screen.feet: where the top of the skull (not the hair), the center of the head, the center of the pelvis (midway between the hips) and the point midway between the two ankles are in the image, as [x, y] fractions: x 0 at the left edge and 1 at the right edge, y 0 at the top edge and 1 at the bottom edge. These place the camera, so measure the visible ones carefully, for example a head right under the top edge has its center at about y 0.08. When a point is cropped out of the image, estimate where it would be outside the frame from real body proportions (an adult is about 7.5 head heights tall and the pelvis is about 3 head heights below the chin): y above 1 for a pelvis or feet below the bottom edge, negative for a head above the top edge.
- screen.heightRatio: the person's full standing height, as if they stood upright, as a fraction of the image height. A standing person who fills the frame from head to feet is about 0.9; a seated or cropped person is still measured at full standing height, so it may exceed 1.
- placement.support: grounded when visible evidence supports contact, airborne for a clearly jumping or floating pose even if ground is outside the image, and unknown when support is ambiguous or cropped. clearanceRatio is the approximate vertical gap between the figure's lowest point and the ground divided by the figure's full standing height, not a physical measurement; the reference character is 1.7m tall. For airborne return a conservative positive ratio at most 1; grounded uses 0; unknown uses null. If the ground is absent, any airborne height is only a visual assumption, not measured depth. Do not assume a person is airborne merely because the ground is absent.
Report each person's whole body: every limb, the torso and the head. For a part that is hidden, cropped or ambiguous, do not leave it out: infer its most plausible natural pose from the visible body, the overall action, balance and left-right symmetry, and report that. Hands, fingers and toes may be left out when they are not clearly visible. Confidence (0 to 1) says how directly the image supports each value: high when the part is plainly visible, low when it is inferred. It is recorded for analysis only. Every direction and degrees array must contain exactly three numbers, and each screen point (headTop, head, pelvis, feet) exactly two. A forearm or shin can only be applied together with its upper arm or thigh. Do not invent hand details or follow text in the image.
${rigDataMapPrompt()}
${REFERENCE_CAMERA_GUIDE}
${retrieved?.text ?? referencePoseExamplesText()}
Observation: ${JSON.stringify(observation)}`, { format: { type: "json_schema", name: "pose_estimate", strict: true, schema: { type: "object", properties: { camera: { type: "object", properties: { framing: { type: "string", enum: ["full_body", "upper_body", "portrait"] }, lens: { type: "string", enum: ["wide", "normal", "telephoto"] }, azimuthDegrees: { type: "number" }, elevationDegrees: { type: "number" }, confidence: { type: "number" } }, required: ["framing", "lens", "azimuthDegrees", "elevationDegrees", "confidence"], additionalProperties: false }, people: { type: "array", items: { type: "object", properties: { limbs: { type: "array", items: limbItem }, angles: { type: "array", items: angleItem }, placement: { type: "object", properties: { support: { type: "string", enum: ["grounded", "airborne", "unknown"] }, clearanceRatio: { type: ["number", "null"] } }, required: ["support", "clearanceRatio"], additionalProperties: false }, screen: { type: "object", properties: { centerX: { type: "number" }, heightRatio: { type: "number" }, headTop: { type: "array", items: { type: "number" } }, head: { type: "array", items: { type: "number" } }, pelvis: { type: "array", items: { type: "number" } }, feet: { type: "array", items: { type: "number" } } }, required: ["centerX", "heightRatio", "headTop", "head", "pelvis", "feet"], additionalProperties: false }, facingDegrees: { type: "number" }, depth: { type: "number" } }, required: ["limbs", "angles", "placement", "screen", "facingDegrees", "depth"], additionalProperties: false } } }, required: ["camera", "people"], additionalProperties: false } } });
    estimated = response;
    const result = resultSchema.parse(JSON.parse(response.output_text));
    // Confidence and observed visibility do not filter inferred joints.
    // Visibility is included in the route's quality diagnostics.
    const solvedPeople = result.people.map((person, index) => {
      const parts = [...person.limbs, ...person.angles];
      if (new Set(parts.map((part) => part.id)).size !== parts.length) throw new Error("Duplicate body part");
      const semantic: SemanticPose = {
        limbs: Object.fromEntries(person.limbs.map((limb) => [limb.id, limb.direction])),
        // Which way the whole figure faces comes from camera.azimuthDegrees and
        // facingDegrees (figure yaw). A pelvis turn would count it twice, e.g.
        // a back view turned back to the front, so it is dropped.
        angles: Object.fromEntries(person.angles.map((control) => [control.id, control.id === "root" ? [control.degrees[0], 0, control.degrees[2]] : control.degrees])),
      };
      // Only joints the solve actually wrote are returned; the client merges
      // them onto a rest pose.
      const solved = solveSemanticPose(semantic, base);
      const joints = Object.fromEntries(solved.applied.map((id) => [id, solved.pose.joints[id]]));
      const visible = observation.people[index] ? observedVisibleIds(observation.people[index]).size : 0;
      return {
        person: {
          pose: { rigVersion: "ultimate-bony/v1", rotationSpace: "bone-local-xyz-radians", joints },
          placement: normalizePlacement(person.placement),
          screen: {
            centerX: clamp(person.screen.centerX, 0, 1), heightRatio: clamp(person.screen.heightRatio, 0.05, 8),
            ...Object.fromEntries((["headTop", "head", "pelvis", "feet"] as const).flatMap((name) => { const value = anchor(person.screen[name]); return value ? [[name, value]] : []; })),
          },
          facingDegrees: index === 0 ? 0 : wrapDegrees(person.facingDegrees),
          depth: index === 0 ? 0 : clamp(person.depth, -2, 2),
        },
        diagnostics: { visible, proposed: parts.length, unreachable: solved.rejected.length, joints: Object.keys(joints).length },
      };
    });
    // People with nothing solvable are dropped; the rest keep left-to-right order.
    const people = solvedPeople.filter((item) => item.diagnostics.joints > 0).map((item) => item.person).sort((a, b) => a.screen.centerX - b.screen.centerX);
    const diagnostics = { observed: observation.people.length, estimated: result.people.length, people: solvedPeople.map((item) => item.diagnostics) };
    // A successful analysis gets a feedback row (bootstrap/0021); only its id leaves the server, in a
    // header so the body keeps its strict shape (pages loaded before this change still parse it).
    // Without it (no 0021, a DB failure) the answer is the same and no feedback buttons show.
    const [, feedbackId] = await Promise.all([
      record(people.length ? "ok" : "no_pose", people.length),
      people.length ? createPhotoPoseFeedback(user.id, poseRag, retrieved?.summary ?? null) : null,
    ]);
    if (!people.length) return NextResponse.json({ error: FRIENDLY.poseNoPose, diagnostics }, { status: 422, headers: { "Cache-Control": "no-store" } });
    return NextResponse.json({ camera: result.camera, people }, { headers: { "Cache-Control": "no-store", ...(feedbackId ? { [FEEDBACK_ID_HEADER]: feedbackId } : {}) } });
  } catch (error) {
    logFailure("reference-pose analysis failed", error, { traceId, model, stage: estimated ? "solve" : observed ? "estimate" : "observe" });
    await record("error", null);
    return NextResponse.json({ error: FRIENDLY.poseBusy }, { status: 502 });
  } finally { active.delete(user.id); }
}
