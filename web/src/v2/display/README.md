# V2 display

Start at [mapRenderer.ts](../mapRenderer.ts) and enter through [mapView.ts](mapView.ts). [mapState.ts](mapState.ts) retains the world and current render request. [appearance.ts](appearance.ts) applies the resolved look, then [groundProducts.ts](groundProducts.ts) and [materialInputs.ts](materialInputs.ts) prepare revisioned ground inputs. [materialTiles.ts](materialTiles.ts) binds those inputs to a GPU family and owns the overview miniature for its revision.

[composedView.ts](composedView.ts) owns installation and recovery of the [live compositor](../../render/live/README.md). It connects [cartography](cartographyProducts.ts), [water](waterProducts.ts) and [town](townProducts.ts) products to the live layers for top and tilted views. A separate [stamp worker](stampPlan.worker.ts) prepares foreground brush placement for Illustration.

[readiness.ts](readiness.ts) checks that the current camera and render request reached presentation. CPU field availability, GPU family readiness, first root and visible completion have separate events. The test hook exposes display diagnostics and `settled()` for callers that need an exact frame. Start with [pending presentation](../../../tests/display.pendingPresentation.test.ts) and [capture readiness](../../../tests/cityCaptureReadiness.test.ts).

[Ground style authoring and qualification](../../../../docs/GROUND_STYLE_AUTHORING.md)
