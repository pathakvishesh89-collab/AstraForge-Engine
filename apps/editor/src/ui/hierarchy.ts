import type { Entity } from '@astra/core';
import { h, icon, clear, iconButton } from './dom';
import { contextMenu } from './widgets';
import type { Editor } from '../editor';

/** Scene outliner with search, drag-to-reparent, visibility and context menus. */
export class HierarchyPanel {
  readonly root: HTMLElement;
  private list: HTMLElement;
  private countLabel: HTMLElement;
  private searchInput: HTMLInputElement;
  private query = '';
  private collapsed = new Set<Entity>();
  private dragEntity: Entity | null = null;
  private dropTarget: Entity | null = null;

  constructor(private readonly editor: Editor) {
    this.searchInput = h('input', {
      class: 'search-input',
      type: 'search',
      placeholder: 'Search entities…',
      spellcheck: false,
      on: {
        input: () => {
          this.query = this.searchInput.value.trim().toLowerCase();
          this.render();
        },
      },
    }) as HTMLInputElement;
    this.countLabel = h('span', { class: 'panel-count', text: '0' });
    this.list = h('div', { class: 'hierarchy-list' });

    this.root = h(
      'aside',
      { class: 'panel hierarchy-panel' },
      h(
        'header',
        { class: 'panel-header' },
        h('div', { class: 'panel-title' }, icon('grid', 14), h('span', { text: 'Hierarchy' }), this.countLabel),
        h(
          'div',
          { class: 'panel-actions' },
          iconButton('plus', 'Create entity', (e) => this.openCreateMenu(e)),
          iconButton('trash', 'Delete selected (Del)', () => this.editor.deleteSelection()),
        ),
      ),
      h('div', { class: 'panel-search' }, icon('search', 13), this.searchInput),
      this.list,
      h(
        'footer',
        { class: 'panel-footer' },
        h('span', { class: 'muted', text: 'Drag to reparent · double-click to rename' }),
      ),
    );

    this.root.addEventListener('contextmenu', (e) => {
      if ((e.target as HTMLElement).closest('.hierarchy-row')) return;
      e.preventDefault();
      this.openCreateMenu(e);
    });
  }

  private openCreateMenu(e: MouseEvent): void {
    const rect = (e.currentTarget as HTMLElement)?.getBoundingClientRect?.();
    const x = rect ? rect.left : e.clientX;
    const y = rect ? rect.bottom + 4 : e.clientY;
    contextMenu(
      [
        { label: 'Empty Entity', icon: 'plus', onClick: () => this.editor.createEntity('Entity') },
        { separator: true },
        { label: 'Cube', icon: 'cube', onClick: () => this.editor.createPrimitive('primitive:cube') },
        { label: 'Sphere', icon: 'sphere', onClick: () => this.editor.createPrimitive('primitive:sphere') },
        { label: 'Cylinder', icon: 'cube', onClick: () => this.editor.createPrimitive('primitive:cylinder') },
        { label: 'Cone', icon: 'cube', onClick: () => this.editor.createPrimitive('primitive:cone') },
        { label: 'Capsule', icon: 'cube', onClick: () => this.editor.createPrimitive('primitive:capsule') },
        { label: 'Torus', icon: 'torus', onClick: () => this.editor.createPrimitive('primitive:torus') },
        { label: 'Plane', icon: 'plane', onClick: () => this.editor.createPrimitive('primitive:plane') },
        { separator: true },
        { label: 'Camera', icon: 'camera', onClick: () => this.editor.createCamera() },
        { label: 'Point Light', icon: 'light', onClick: () => this.editor.createLight('point') },
        { label: 'Spot Light', icon: 'light', onClick: () => this.editor.createLight('spot') },
        { separator: true },
        { label: 'Physics Cube', icon: 'physics', onClick: () => this.editor.createPhysicsCube() },
      ],
      x,
      y,
    );
  }

  refresh(): void {
    this.render();
  }

  private matches(entity: Entity): boolean {
    if (!this.query) return true;
    const world = this.editor.engine.world;
    if (world.getName(entity).toLowerCase().includes(this.query)) return true;
    return world.getChildren(entity).some((child) => this.matches(child));
  }

  private render(): void {
    clear(this.list);
    const world = this.editor.engine.world;
    this.countLabel.textContent = String(world.entityCount);
    let visible = 0;
    for (const root of world.getRoots()) {
      if (!this.matches(root)) continue;
      this.renderRow(root, 0, true);
      visible++;
    }
    if (visible === 0) {
      this.list.appendChild(
        h('div', { class: 'empty-list' }, icon('search', 18), h('span', { text: this.query ? 'No matching entities' : 'Scene is empty' })),
      );
    }
  }

  private componentIcon(entity: Entity): string {
    const world = this.editor.engine.world;
    if (world.hasType(entity, 'Camera')) return 'camera';
    if (world.hasType(entity, 'SpotLight') || world.hasType(entity, 'PointLight')) return 'light';
    if (world.hasType(entity, 'ScriptComponent')) return 'script';
    const renderer = world.getRaw(entity, 'MeshRenderer');
    if (renderer) {
      const mesh = String(renderer.mesh ?? '');
      if (mesh.includes('sphere')) return 'sphere';
      if (mesh.includes('torus') || mesh.includes('ring')) return 'torus';
      if (mesh.includes('plane')) return 'plane';
      return 'cube';
    }
    return 'dot';
  }

  private renderRow(entity: Entity, depth: number, isRoot: boolean): void {
    const world = this.editor.engine.world;
    const children = world.getChildren(entity);
    const collapsed = this.collapsed.has(entity);
    const active = world.isActiveSelf(entity);
    const selected = this.editor.selection === entity;

    const row = h(
      'div',
      {
        class: `hierarchy-row ${selected ? 'selected' : ''} ${active ? '' : 'inactive'} ${this.dropTarget === entity ? 'drop-target' : ''}`,
        draggable: 'true',
        style: { paddingLeft: `${8 + depth * 14}px` },
        on: {
          click: (e) => {
            e.stopPropagation();
            this.editor.select(entity);
          },
          dblclick: (e) => {
            e.stopPropagation();
            this.beginRename(entity, row);
          },
          contextmenu: (e) => {
            e.preventDefault();
            e.stopPropagation();
            this.editor.select(entity);
            this.openEntityMenu(entity, (e as MouseEvent).clientX, (e as MouseEvent).clientY);
          },
          dragstart: (e) => {
            this.dragEntity = entity;
            (e as DragEvent).dataTransfer?.setData('text/astra-entity', String(entity));
            (e as DragEvent).dataTransfer!.effectAllowed = 'move';
          },
          dragend: () => {
            this.dragEntity = null;
            this.dropTarget = null;
            this.render();
          },
          dragover: (e) => {
            if (this.dragEntity === null || this.dragEntity === entity) return;
            e.preventDefault();
            if (this.dropTarget !== entity) {
              this.dropTarget = entity;
              this.render();
            }
          },
          dragleave: () => {
            if (this.dropTarget === entity) {
              this.dropTarget = null;
              this.render();
            }
          },
          drop: (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (this.dragEntity !== null) this.editor.reparent(this.dragEntity, entity);
            this.dragEntity = null;
            this.dropTarget = null;
            this.render();
          },
        },
      },
      children.length > 0
        ? h(
            'span',
            {
              class: `tree-chevron ${collapsed ? 'collapsed' : ''}`,
              on: {
                click: (e) => {
                  e.stopPropagation();
                  if (collapsed) this.collapsed.delete(entity);
                  else this.collapsed.add(entity);
                  this.render();
                },
              },
            },
            icon('chevronDown', 12),
          )
        : h('span', { class: 'tree-chevron-spacer' }),
      h('span', { class: `tree-icon ${this.componentIcon(entity)}` }, icon(this.componentIcon(entity), 13)),
      h('span', { class: 'tree-name', text: world.getName(entity) }),
      h(
        'button',
        {
          class: `tree-eye ${active ? '' : 'off'}`,
          title: active ? 'Hide' : 'Show',
          on: {
            click: (e) => {
              e.stopPropagation();
              this.editor.setEntityActive(entity, !active);
            },
          },
        },
        icon(active ? 'eye' : 'eyeOff', 13),
      ),
    );

    this.list.appendChild(row);
    if (!collapsed) {
      for (const child of children) {
        if (!this.matches(child)) continue;
        this.renderRow(child, depth + 1, false);
      }
    }
    void isRoot;
  }

  private beginRename(entity: Entity, row: HTMLElement): void {
    const world = this.editor.engine.world;
    const nameEl = row.querySelector<HTMLElement>('.tree-name');
    if (!nameEl) return;
    const input = h('input', { class: 'inline-name', type: 'text', value: world.getName(entity) }) as HTMLInputElement;
    nameEl.replaceWith(input);
    input.focus();
    input.select();
    const finish = (commit: boolean) => {
      if (commit && input.value.trim() && input.value !== world.getName(entity)) {
        this.editor.renameEntity(entity, input.value.trim());
      }
      this.render();
    };
    input.addEventListener('blur', () => finish(true));
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') finish(true);
      if (e.key === 'Escape') finish(false);
      e.stopPropagation();
    });
  }

  private openEntityMenu(entity: Entity, x: number, y: number): void {
    const world = this.editor.engine.world;
    const items = [
      { label: 'Rename', icon: 'script', shortcut: 'F2', onClick: () => this.editor.renameSelected() },
      { label: 'Duplicate', icon: 'copy', shortcut: 'Ctrl+D', onClick: () => this.editor.duplicateSelection() },
      { label: 'Delete', icon: 'trash', shortcut: 'Del', danger: true, onClick: () => this.editor.deleteSelection() },
      { separator: true },
      { label: world.isActiveSelf(entity) ? 'Hide' : 'Show', icon: 'eye', onClick: () => this.editor.setEntityActive(entity, !world.isActiveSelf(entity)) },
      { separator: true },
      {
        label: 'Add Child',
        icon: 'plus',
        submenu: [
          { label: 'Empty', icon: 'plus', onClick: () => this.editor.createEntity('Entity', entity) },
          { label: 'Cube', icon: 'cube', onClick: () => this.editor.createPrimitive('primitive:cube', entity) },
          { label: 'Sphere', icon: 'sphere', onClick: () => this.editor.createPrimitive('primitive:sphere', entity) },
          { label: 'Point Light', icon: 'light', onClick: () => this.editor.createLight('point', entity) },
        ],
      },
      { label: 'Unparent', icon: 'undo', disabled: world.getParent(entity) === null, onClick: () => this.editor.reparent(entity, null) },
      { separator: true },
      { label: 'Focus', icon: 'search', shortcut: 'F', onClick: () => this.editor.focusSelection() },
    ];
    contextMenu(items, x, y);
  }
}
