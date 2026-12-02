# Style specifications

Start with [spec.ts](spec.ts) for the authored spec, resolved stack and material recipe types. [index.ts](index.ts) registers presets and ground variants from [styles/](styles), and [defaults.ts](defaults.ts) provides palette inheritance and shared traits. [resolve.ts](resolve.ts) combines a composition, palette, context and world inputs into the materials and drawing choices needed by each render target.

These are data and resolution functions. They can run before a WebGL2 context exists, and the same resolved style can be used after replacement of that context. [V2 display](../../v2/display/README.md) binds world inputs to the recipe, [ground](../ground/README.md) selects the baker family, and [city](../city/README.md) consumes the resolved town look. [report.ts](report.ts) connects requested choices to the presented V2 frame.

Use [style resolution](../../../tests/styleResolution.test.ts), [style reports](../../../tests/styleReport.test.ts) and [ground family selection](../../../tests/groundFamilies.test.ts) to follow a change from the preset to the renderer.

[Ground style authoring and qualification](../../../../docs/GROUND_STYLE_AUTHORING.md)
