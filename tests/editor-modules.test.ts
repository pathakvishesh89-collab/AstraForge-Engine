import { describe, expect, it } from 'vitest';

describe('Editor modules', () => {
  it('load without touching the DOM at import time', async () => {
    const dom = await import('../apps/editor/src/ui/dom');
    const widgets = await import('../apps/editor/src/ui/widgets');
    const viewport = await import('../apps/editor/src/ui/viewport');
    const hierarchy = await import('../apps/editor/src/ui/hierarchy');
    const inspector = await import('../apps/editor/src/ui/inspector');
    const dock = await import('../apps/editor/src/ui/dock');
    const editor = await import('../apps/editor/src/editor');
    expect(dom.h).toBeTypeOf('function');
    expect(dom.icon).toBeTypeOf('function');
    expect(widgets.numberField).toBeTypeOf('function');
    expect(viewport.Viewport).toBeTypeOf('function');
    expect(hierarchy.HierarchyPanel).toBeTypeOf('function');
    expect(inspector.InspectorPanel).toBeTypeOf('function');
    expect(dock.DockPanel).toBeTypeOf('function');
    expect(editor.Editor).toBeTypeOf('function');
    expect(editor.UndoStack).toBeTypeOf('function');
  });

  it('runs the undo stack in order', async () => {
    const { UndoStack } = await import('../apps/editor/src/editor');
    const stack = new UndoStack();
    const log: string[] = [];
    stack.push({ label: 'one', undo: () => log.push('undo1'), redo: () => log.push('redo1') });
    stack.push({ label: 'two', undo: () => log.push('undo2'), redo: () => log.push('redo2') });
    expect(stack.undoLabel).toBe('two');
    expect(stack.undo()).toBe(true);
    expect(stack.undo()).toBe(true);
    expect(stack.undo()).toBe(false);
    expect(stack.redo()).toBe(true);
    expect(log).toEqual(['undo2', 'undo1', 'redo1']);
    stack.push({ label: 'three', undo: () => log.push('undo3'), redo: () => log.push('redo3') });
    expect(stack.canRedo).toBe(false);
    expect(stack.undo()).toBe(true);
    expect(log[log.length - 1]).toBe('undo3');
  });
});
