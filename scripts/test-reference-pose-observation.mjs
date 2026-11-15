import { test } from "node:test";
import assert from "node:assert/strict";
import { observationSchema, observedVisibleIds } from "../app/api/reference-pose/observation.ts";

const schema = observationSchema(["head", "shoulder_l", "knee_l"]);
const joint = (id, visibility) => ({ id, visibility, screenDirection: "unknown", bending: "unknown" });
const observation = (joints) => ({ view: "front", subjectLaterality: "subject left is image right", joints });

test("only explicitly visible observations pass the visibility gate", () => {
  const value = schema.parse(observation([joint("head", "visible"), joint("shoulder_l", "occluded"), joint("knee_l", "uncertain")]));
  assert.deepEqual([...observedVisibleIds(value)], ["head"]);
  assert.equal(observedVisibleIds(schema.parse(observation([joint("head", "cropped")]))).size, 0);
  assert.equal(observedVisibleIds(schema.parse(observation([]))).size, 0);
});

test("malformed, duplicate, unknown and extra observation fields fail closed", () => {
  for (const input of [observation([joint("head", "visible"), joint("head", "occluded")]), observation([joint("unknown", "visible")]), observation([joint("head", "maybe")]), { ...observation([]), extra: true }, observation([{ ...joint("head", "visible"), extra: true }])]) {
    assert.equal(schema.safeParse(input).success, false);
  }
});
