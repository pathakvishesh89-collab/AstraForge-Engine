import { describe, expect, it } from 'vitest';
import { World, updateWorldTransforms } from '@astra/core';
import { AnimationClip, AnimationPlayer, AnimationSystem, type AnimationClipJson } from '@astra/animation';
import { createFoundryBundle } from '@astra/content';

const hover: AnimationClipJson = {
  id: 'anim:test-hover',
  name: 'Test Hover',
  duration: 2,
  loop: true,
  tracks: [
    {
      channel: 'position',
      keys: [
        { t: 0, v: [0, 0, 0] },
        { t: 1, v: [0, 2, 0] },
        { t: 2, v: [0, 0, 0] },
      ],
    },
  ],
};

describe('AnimationClip', () => {
  it('samples position tracks with easing', () => {
    const clip = new AnimationClip(hover);
    const out = { x: 0, y: 0, z: 0 };
    const world = new World();
    const entity = world.createEntity('Animated');
    const transform = world.getTransform(entity)!;

    clip.sample(1, transform);
    expect(transform.position.y).toBeCloseTo(2, 5);

    clip.sample(0.5, transform);
    expect(transform.position.y).toBeGreaterThan(0);
    expect(transform.position.y).toBeLessThan(2);

    // sampling is time based, not stateful
    clip.sample(0, transform);
    expect(transform.position.y).toBeCloseTo(0, 5);
    void out;
  });

  it('reports duration from keyframes when omitted', () => {
    const clip = new AnimationClip({ ...hover, duration: 0 });
    expect(clip.duration).toBe(2);
  });

  it('round-trips through JSON', () => {
    const clip = new AnimationClip(hover);
    const json = clip.toJson();
    expect(json.id).toBe(hover.id);
    expect(json.tracks.length).toBe(1);
    expect(json.tracks[0].keys[1].v).toEqual([0, 2, 0]);
  });
});

describe('AnimationSystem', () => {
  it('advances playing clips on AnimationPlayer entities', () => {
    const world = new World();
    const system = new AnimationSystem();
    system.loadJson([hover]);

    const entity = world.createEntity('Drone');
    world.addComponent(entity, AnimationPlayer, { clip: 'anim:test-hover', playing: true, speed: 1, time: 0 });

    system.update(world, 0.5);
    updateWorldTransforms(world);
    const transform = world.getTransform(entity)!;
    expect(transform.position.y).toBeGreaterThan(0.5);
    expect(transform.position.y).toBeLessThan(1.6);

    const player = world.get(entity, AnimationPlayer)!;
    expect(player.time).toBeCloseTo(0.5, 4);
  });

  it('does not advance paused players', () => {
    const world = new World();
    const system = new AnimationSystem();
    system.loadJson([hover]);
    const entity = world.createEntity('Drone');
    world.addComponent(entity, AnimationPlayer, { clip: 'anim:test-hover', playing: false, speed: 1, time: 0 });
    system.update(world, 1);
    expect(world.getTransform(entity)!.position.y).toBe(0);
  });

  it('ships the Foundry hover clip', () => {
    const bundle = createFoundryBundle();
    expect(bundle.animations.length).toBeGreaterThan(0);
    const system = new AnimationSystem();
    system.loadJson(bundle.animations);
    const clip = system.getClip(bundle.animations[0].id);
    expect(clip).toBeDefined();
    expect(clip!.tracks.length).toBeGreaterThan(0);
  });
});
