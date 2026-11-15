# Synthetic pose dataset (local only)

Generate a small deterministic *pose specification* and rendered image set, without user images, network AI calls, or database writes:

```sh
node scripts/pose-dataset/generate.cjs /absolute/path/to/new-dataset-directory
node --test scripts/pose-dataset/test.cjs
```

The output directory must not exist, preventing accidental replacement of prior data. Requires project dependencies and a Playwright-compatible Chromium. On macOS the installed Google Chrome is selected; set `POSE_DATASET_CHROMIUM` to another executable if needed, or install Playwright Chromium. Local HTTP serves only the rig asset and Three.js files; it binds to loopback. Output defaults to `artifacts/pose-dataset` if no argument is supplied.

`manifest.json` contains the GLB SHA-256, 32 render records (eight pose presets, four camera views), full pose used for each image, camera parameters, model transform, and provenance. Pose IDs, rather than individual rendered views, are assigned to `train` or `eval` to avoid the same exact pose leaking across splits. Poses are parsed by the application's rig schema before rendering. Each specified bone receives its exact recorded absolute local XYZ rotation; omitted bones are reset to zero. The actual preset values have been clamped by the existing experimental rig limits.

The renderer uses the same rest-bounds scaling and centering as the workroom. It does **not** yet implement the workroom's dynamic skinned-mesh grounding correction. `modelTransform.grounding` explicitly records this as `rest-bounds-only`: seated/dynamic poses can float or intersect a ground plane, and this dataset cannot be used to assess grounding. No automatic visibility labels are inferred (`visibility: "unknown"`). Camera framing labels identify presets, not verified visibility; camera parameters and the render itself are the source of truth. Preset semantics and anatomical plausibility are not independently verified. These synthetic examples are not human-photo training data and are not expert-approved labels.

Images are deterministic only within the same browser, graphics driver and Three.js environment; GPU rendering and anti-aliasing may differ between machines. Inspect samples and carry out independent review before any use as ground-truth quality benchmarks. Dataset creation does not fine-tune a model or send examples to an API.
