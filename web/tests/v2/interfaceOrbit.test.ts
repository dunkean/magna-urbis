import { describe, expect, it } from 'vitest';
import { createCameraPose, poseCamera } from '../../src/render/world/camera';
import { createViewerNavigation } from '../../src/ui/viewerNavigation';

function navigation(pitch = 0.55) {
  const nav = createViewerNavigation(
    () => true,
    () => {},
  );
  nav.resize(1100, 750);
  nav.contentChanged(4000, false);
  nav.setView({ cx: 1700, cy: 2100, scale: 1.54, pitch, yaw: 0.6 });
  return nav;
}

describe('changing the map interface', () => {
  it('keeps the orbit and its target through a round trip and the following resize notifications', () => {
    const nav = navigation();
    const before = poseCamera(createCameraPose(), nav.camera, nav.h);
    for (const [w, h] of [
      [1600, 900],
      [1100, 750],
    ]) {
      nav.resize(w, h, true);
      nav.resize(w, h);
      nav.step();
      const after = poseCamera(createCameraPose(), nav.camera, nav.h);
      expect(after.target).toEqual(before.target);
      expect(after.distance).toBeCloseTo(before.distance, 9);
      for (let i = 0; i < 3; i++) expect(after.eye[i]).toBeCloseTo(before.eye[i], 9);
    }
  });

  it('also adjusts the destination of a wheel zoom in progress', () => {
    const nav = navigation();
    nav.easeZoomBy(2);
    nav.resize(1600, 900, true);
    const now = performance.now();
    for (let i = 1; i <= 12; i++) nav.step(now + i * 64);
    expect(nav.zooming).toBe(false);
    expect(nav.camera.scale).toBeCloseTo(1.54 * 2 * (900 / 750));
  });

  it('leaves ordinary resizing and a rotated plan alone', () => {
    const orbit = navigation();
    orbit.resize(1600, 900);
    expect(orbit.camera.scale).toBe(1.54);
    const plan = navigation(0);
    plan.resize(1600, 900, true);
    expect(plan.camera.scale).toBe(1.54);
  });

  it.each(['walk', 'fly'] as const)('leaves the free eye and stored scale alone in %s mode', mode => {
    const nav = navigation();
    nav.setNavigation(mode);
    const before = nav.camera;
    nav.resize(1600, 900, true);
    nav.step();
    expect(nav.camera).toEqual(before);
  });
});
