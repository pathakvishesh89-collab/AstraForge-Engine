import { describe, expect, it } from 'vitest';
import { World } from '@astra/core';
import { Time } from '@astra/core';
import { ScriptComponent, ScriptHost, ScriptLibrary } from '@astra/scripting';
import { PhysicsWorld } from '@astra/physics';
import { AudioSystem } from '@astra/audio';
import type { InputSystem } from '@astra/input';
import { DEMO_SCRIPTS } from '@astra/content';

/** Input is browser-only; scripts in these tests never touch it. */
const fakeInput = {} as InputSystem;

function makeHost(source: string): { world: World; host: ScriptHost; library: ScriptLibrary; entity: number } {
  const world = new World();
  const library = new ScriptLibrary();
  library.add({ id: 'script:test', name: 'Test', source, description: '' });
  const host = new ScriptHost(
    world,
    {
      input: fakeInput,
      time: new Time(),
      audio: new AudioSystem(),
      physics: new PhysicsWorld(),
      engine: null,
    },
    library,
  );
  const entity = world.createEntity('Scripted');
  world.addComponent(entity, ScriptComponent, { script: 'script:test', enabled: true });
  return { world, host, library, entity };
}

describe('ScriptHost', () => {
  it('exposes declared defaults', () => {
    const { host } = makeHost('const defaults = { speed: 2.5, label: "hi" };');
    const defaults = host.getDefaults('script:test');
    expect(defaults).toEqual({ speed: 2.5, label: 'hi' });
  });

  it('runs lifecycle callbacks and keeps per-instance closure state', () => {
    const { world, host, entity } = makeHost(`
      let ticks = 0;
      const defaults = { step: 0.25 };
      function onStart(ctx) { ctx.started = true; }
      function onUpdate(dt, ctx) {
        ticks++;
        ctx.transform.position.y = ticks * ctx.step;
        ctx.transform.markDirty();
      }
    `);
    const worldRef = world;
    host.start();
    for (let i = 0; i < 4; i++) host.update(1 / 60);
    const t = worldRef.getTransform(entity)!;
    expect(t.position.y).toBeCloseTo(1, 5);
  });

  it('applies script props from the component', () => {
    const { world, host, entity } = makeHost(`
      const defaults = { step: 0.25 };
      let ticks = 0;
      function onUpdate(dt, ctx) {
        ticks++;
        ctx.transform.position.y = ticks * ctx.step;
      }
    `);
    const comp = world.get(entity, ScriptComponent)!;
    comp.props = { step: 2 };
    host.start();
    host.update(0.016);
    host.update(0.016);
    expect(world.getTransform(entity)!.position.y).toBeCloseTo(4, 5);
  });

  it('isolates runtime errors without breaking the loop', () => {
    const { host } = makeHost(`
      function onUpdate() { throw new Error('boom'); }
    `);
    host.start();
    expect(() => host.update(0.016)).not.toThrow();
    expect(() => host.update(0.016)).not.toThrow();
  });

  it('recompiles scripts on reload', () => {
    const { world, host, library, entity } = makeHost(`
      function onUpdate(dt, ctx) { ctx.transform.position.x = 1; }
    `);
    host.start();
    host.update(0.016);
    expect(world.getTransform(entity)!.position.x).toBe(1);

    const asset = library.get('script:test')!;
    asset.source = `function onUpdate(dt, ctx) { ctx.transform.position.x = 9; }`;
    host.reload('script:test');
    host.update(0.016);
    expect(world.getTransform(entity)!.position.x).toBe(9);
  });

  it('compiles every shipped demo script', () => {
    const world = new World();
    const library = new ScriptLibrary();
    for (const script of DEMO_SCRIPTS) library.add(script);
    const host = new ScriptHost(
      world,
      { input: fakeInput, time: new Time(), audio: new AudioSystem(), physics: new PhysicsWorld(), engine: null },
      library,
    );
    for (const script of DEMO_SCRIPTS) {
      const compiled = host.compile(script);
      expect(compiled.error, `${script.id}: ${compiled.error}`).toBeUndefined();
      expect(compiled.defaults).toBeTypeOf('object');
    }
  });
});
