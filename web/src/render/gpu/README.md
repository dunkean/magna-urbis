# WebGL2 resources and vector replay

Start at [context.ts](context.ts) for per-context limits, allocation accounting and the timer epoch. [targets.ts](targets.ts) checks real storage creation before a caller can admit it and distinguishes errors queued before creation from an error the allocation itself raised. Resource owners hold and release their allocations, while context loss advances the generation and clears the ledger.

The vector path starts at [recorder.ts](recorder.ts), which records drawing commands. [replay.ts](replay.ts) submits those commands with the resources of the target context. The [live rasterizer](liveRasterizer.ts) uses replay to produce cached map overlays. The [compositor](../live/README.md) and [ground baker](../ground/README.md) use the same allocation and error contracts for their own targets.

See [allocation accounting](../../../tests/gpuAllocation.test.ts) and [checked creation, fences and timer epochs](../../../tests/gpuTargets.test.ts). For a consumer of recorded vector work, start with [live overlays](../../../tests/render.liveOverlay.test.ts).

[Ground style authoring and qualification](../../../../docs/GROUND_STYLE_AUTHORING.md)
