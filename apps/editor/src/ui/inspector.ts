import { Color, Quat, Vec2, Vec3, Vec4 } from '@astra/math';
import {
  allComponentClasses,
  clonePropValue,
  componentLabel,
  getComponentClass,
  type Entity,
  type PropertyDef,
} from '@astra/core';
import { h, icon, iconButton, clear } from './dom';
import {
  colorField,
  contextMenu,
  numberField,
  section,
  selectField,
  sliderField,
  textField,
  toggleField,
  vec3Field,
  type MenuItem,
  type Section,
} from './widgets';
import type { Editor } from '../editor';
import type { Material } from '@astra/renderer';

/** Entity / material / environment inspector. */
export class InspectorPanel {
  readonly root: HTMLElement;
  private content: HTMLElement;
  private titleLabel: HTMLElement;
  private valueRefreshers: Array<() => void> = [];

  constructor(private readonly editor: Editor) {
    this.titleLabel = h('span', { text: 'Inspector' });
    this.content = h('div', { class: 'inspector-content' });
    this.root = h(
      'aside',
      { class: 'panel inspector-panel' },
      h(
        'header',
        { class: 'panel-header' },
        h('div', { class: 'panel-title' }, icon('settings', 14), this.titleLabel),
      ),
      this.content,
    );
  }

  refresh(): void {
    this.valueRefreshers = [];
    clear(this.content);
    const editor = this.editor;
    if (editor.selectedMaterial) {
      this.titleLabel.textContent = 'Material';
      this.renderMaterial();
      return;
    }
    const entity = editor.selection;
    if (entity !== null && editor.engine.world.isAlive(entity)) {
      this.titleLabel.textContent = 'Inspector';
      this.renderEntity(entity);
      return;
    }
    this.titleLabel.textContent = 'Scene';
    this.renderEnvironment();
  }

  /** Cheap update of numeric widgets while dragging a gizmo. */
  refreshValues(): void {
    for (const fn of this.valueRefreshers) fn();
  }

  scrollToEnvironment(): void {
    this.refresh();
    const el = this.content.querySelector('[data-env-anchor]');
    el?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  // ---------------------------------------------------------------- entity

  private renderEntity(entity: Entity): void {
    const editor = this.editor;
    const world = editor.engine.world;

    // header
    const nameInput = h('input', {
      class: 'entity-name-input',
      type: 'text',
      value: world.getName(entity),
      spellcheck: false,
    }) as HTMLInputElement;
    nameInput.addEventListener('change', () => {
      const value = nameInput.value.trim();
      if (value && value !== world.getName(entity)) editor.renameEntity(entity, value);
    });
    nameInput.addEventListener('keydown', (e) => {
      if ((e as KeyboardEvent).key === 'Enter') nameInput.blur();
    });

    const activeToggle = toggleField({
      value: world.isActiveSelf(entity),
      onChange: (v) => editor.setEntityActive(entity, v),
    });

    this.content.appendChild(
      h(
        'div',
        { class: 'entity-header' },
        h('div', { class: 'entity-icon' }, icon(this.entityIcon(entity), 18)),
        h('div', { class: 'entity-title' }, nameInput, h('div', { class: 'entity-meta' }, h('span', { text: `Entity #${entity}` }), h('span', { class: 'dot-sep' }), h('span', { text: `${world.getComponentTypes(entity).length} components` }))),
        activeToggle.root,
      ),
    );

    // transform
    const t = world.getTransform(entity);
    if (t) {
      const transformSection = this.makeSection('Transform', 'move');
      const posField = vec3Field({
        value: t.position,
        step: 0.05,
        onChange: (v) => {
          t.position.copy(v);
          t.markDirty();
          editor.touch();
          editor.forceRedraw();
        },
        onCommit: () => editor.commitTransformComponent(entity, 'position'),
      });
      const euler = t.rotation.toEulerDegrees();
      const rotField = vec3Field({
        value: euler,
        step: 0.2,
        onChange: (v) => {
          t.rotation.copy(Quat.fromEulerDegrees(v.x, v.y, v.z));
          t.markDirty();
          editor.touch();
          editor.forceRedraw();
        },
        onCommit: () => editor.commitTransformComponent(entity, 'rotation'),
      });
      const scaleField = vec3Field({
        value: t.scale,
        step: 0.02,
        onChange: (v) => {
          t.scale.copy(v);
          t.markDirty();
          editor.touch();
          editor.forceRedraw();
        },
        onCommit: () => editor.commitTransformComponent(entity, 'scale'),
      });
      this.valueRefreshers.push(() => {
        posField.set(t.position);
        scaleField.set(t.scale);
        rotField.set(t.rotation.toEulerDegrees());
      });

      transformSection.body.appendChild(this.propRow('Position', posField.root, 'Meters'));
      transformSection.body.appendChild(this.propRow('Rotation', rotField.root, 'Degrees'));
      transformSection.body.appendChild(this.propRow('Scale', scaleField.root));
      const reset = h(
        'button',
        {
          class: 'mini-btn',
          text: 'Reset transform',
          on: {
            click: () => editor.resetTransform(entity),
          },
        },
      );
      transformSection.body.appendChild(h('div', { class: 'section-foot' }, reset));
      this.content.appendChild(transformSection.root);
    }

    // components
    for (const typeName of world.getComponentTypes(entity)) {
      if (typeName === 'Transform') continue;
      const cls = getComponentClass(typeName);
      const instance = world.getRaw(entity, typeName);
      if (!cls || !instance) continue;
      const sec = this.makeSection(componentLabel(cls), this.componentIcon(typeName));
      const actions = h(
        'div',
        { class: 'component-actions' },
        typeName === 'ScriptComponent'
          ? h(
              'button',
              {
                class: 'mini-btn',
                text: 'Edit Script',
                on: {
                  click: () => editor.openScriptEditor(String(instance.script ?? '')),
                },
              },
            )
          : null,
        typeName === 'ScriptComponent'
          ? h(
              'button',
              {
                class: 'mini-btn',
                text: 'Pick',
                on: {
                  click: () => {
                    instance.script = editor.cycleScript(String(instance.script ?? ''));
                    editor.commitComponentChange(entity, typeName);
                  },
                },
              },
            )
          : null,
        h('button', {
          class: 'icon-btn tiny',
          title: 'Remove component',
          on: {
            click: () => editor.removeComponent(entity, typeName),
          },
        }, icon('close', 12)),
      );
      sec.root.querySelector('.section-actions')!.appendChild(actions);

      for (const key of Object.keys(cls.schema)) {
        const def = cls.schema[key];
        if (def.hidden) continue;
        const row = this.buildProperty(entity, typeName, instance, key, def);
        if (row) sec.body.appendChild(row);
      }

      if (typeName === 'ScriptComponent') {
        this.renderScriptProps(entity, instance, sec);
      }

      this.content.appendChild(sec.root);
    }

    // add component
    const addButton = h(
      'button',
      {
        class: 'add-component',
        on: {
          click: (e) => this.openAddComponentMenu(entity, e as MouseEvent),
        },
      },
      icon('plus', 14),
      h('span', { text: 'Add Component' }),
    );
    this.content.appendChild(h('div', { class: 'add-component-wrap' }, addButton));

    void nameInput;
  }

  private renderScriptProps(entity: Entity, instance: any, sec: Section): void {
    const editor = this.editor;
    const scriptId = String(instance.script ?? '');
    const defaults = editor.getScriptDefaults(scriptId);
    if (!defaults) {
      sec.body.appendChild(h('p', { class: 'hint', text: scriptId ? 'Script defaults unavailable — check the console for compile errors.' : 'No script assigned.' }));
      return;
    }
    const keys = Object.keys(defaults);
    if (keys.length === 0) {
      sec.body.appendChild(h('p', { class: 'hint', text: 'This script exposes no inspector properties.' }));
      return;
    }
    instance.props = instance.props ?? {};
    for (const key of keys) {
      const def = defaults[key];
      const current = instance.props[key] ?? def.default;
      const before = clonePropValue(current);
      let control: HTMLElement | null = null;
      if (typeof current === 'number') {
        control = numberField({
          value: current,
          step: 0.1,
          onChange: (v) => {
            instance.props[key] = v;
            editor.touch();
          },
          onCommit: () => editor.commitScriptProp(entity, key, before),
        }).root;
      } else if (typeof current === 'boolean') {
        control = toggleField({
          value: current,
          onChange: (v) => {
            instance.props[key] = v;
            editor.commitScriptProp(entity, key, before);
          },
        }).root;
      } else if (typeof current === 'string' && current.startsWith('#')) {
        control = colorField({
          value: Color.fromSrgbHex(current),
          onChange: (c) => {
            instance.props[key] = c.toHex();
            editor.touch();
          },
          onCommit: () => editor.commitScriptProp(entity, key, before),
        }).root;
      } else if (Array.isArray(current) && current.length === 3) {
        control = vec3Field({
          value: new Vec3(current[0], current[1], current[2]),
          step: 0.05,
          onChange: (v) => {
            instance.props[key] = [v.x, v.y, v.z];
            editor.touch();
          },
          onCommit: () => editor.commitScriptProp(entity, key, before),
        }).root;
      } else {
        control = textField({
          value: String(current ?? ''),
          onChange: (v) => {
            instance.props[key] = v;
            editor.touch();
          },
          onCommit: () => editor.commitScriptProp(entity, key, before),
        }).root;
      }
      sec.body.appendChild(this.propRow(key, control));
    }
  }

  private buildProperty(entity: Entity, typeName: string, instance: any, key: string, def: PropertyDef): HTMLElement | null {
    const editor = this.editor;
    const label = def.label ?? key;
    const before = clonePropValue(instance[key]);
    const commit = () => editor.commitProp(entity, typeName, key, before);

    switch (def.type) {
      case 'number':
      case 'integer': {
        const field = numberField({
          value: Number(instance[key] ?? 0),
          step: def.step ?? (def.type === 'integer' ? 1 : 0.01),
          min: def.min,
          max: def.max,
          unit: def.unit,
          onChange: (v) => {
            instance[key] = def.type === 'integer' ? Math.round(v) : v;
            editor.touch();
          },
          onCommit: commit,
        });
        this.valueRefreshers.push(() => field.set(Number(instance[key] ?? 0)));
        return this.propRow(label, field.root, def.unit);
      }
      case 'boolean': {
        const field = toggleField({
          value: Boolean(instance[key]),
          onChange: (v) => {
            instance[key] = v;
            editor.touch();
            editor.forceRedraw();
            editor.commitProp(entity, typeName, key, before);
          },
        });
        return this.propRow(label, field.root);
      }
      case 'string':
      case 'text': {
        const field = textField({
          value: String(instance[key] ?? ''),
          multiline: def.type === 'text',
          onChange: (v) => {
            instance[key] = v;
            editor.touch();
          },
          onCommit: commit,
        });
        return this.propRow(label, field.root);
      }
      case 'vec2': {
        const value = (instance[key] as Vec2) ?? new Vec2();
        const row = h('div', { class: 'vec2-row' });
        for (const axis of ['x', 'y'] as const) {
          row.appendChild(
            numberField({
              value: value[axis],
              step: def.step ?? 0.05,
              label: axis.toUpperCase(),
              onChange: (v) => {
                (value as any)[axis] = v;
                instance[key] = value;
                editor.touch();
              },
              onCommit: commit,
            }).root,
          );
        }
        return this.propRow(label, row);
      }
      case 'vec3':
      case 'euler': {
        const field = vec3Field({
          value: (instance[key] as Vec3) ?? new Vec3(),
          step: def.step ?? 0.05,
          onChange: (v) => {
            instance[key] = v;
            editor.touch();
            editor.forceRedraw();
          },
          onCommit: commit,
        });
        this.valueRefreshers.push(() => field.set((instance[key] as Vec3) ?? new Vec3()));
        return this.propRow(label, field.root);
      }
      case 'vec4': {
        const value = (instance[key] as Vec4) ?? new Vec4();
        const row = h('div', { class: 'vec2-row' });
        for (const axis of ['x', 'y', 'z', 'w'] as const) {
          row.appendChild(
            numberField({
              value: value[axis],
              step: def.step ?? 0.05,
              label: axis.toUpperCase(),
              onChange: (v) => {
                (value as any)[axis] = v;
                instance[key] = value;
                editor.touch();
              },
              onCommit: commit,
            }).root,
          );
        }
        return this.propRow(label, row);
      }
      case 'quat': {
        const quat = instance[key] as Quat;
        const field = vec3Field({
          value: quat.toEulerDegrees(),
          step: 0.4,
          onChange: (v) => {
            quat.copy(Quat.fromEulerDegrees(v.x, v.y, v.z));
            editor.touch();
            editor.forceRedraw();
          },
          onCommit: commit,
        });
        this.valueRefreshers.push(() => field.set((instance[key] as Quat).toEulerDegrees()));
        return this.propRow(label, field.root, 'Degrees');
      }
      case 'color': {
        const field = colorField({
          value: (instance[key] as Color) ?? new Color(1, 1, 1, 1),
          onChange: (c) => {
            (instance[key] as Color).copy(c);
            editor.touch();
            editor.forceRedraw();
          },
          onCommit: commit,
        });
        return this.propRow(label, field.root);
      }
      case 'enum': {
        const field = selectField({
          value: String(instance[key] ?? ''),
          options: def.options ?? [],
          onChange: (v) => {
            instance[key] = v;
            editor.touch();
            editor.forceRedraw();
            editor.commitProp(entity, typeName, key, before);
          },
        });
        return this.propRow(label, field.root);
      }
      case 'asset': {
        const options = editor.getAssetOptions(def.assetType ?? 'any');
        const withNone = [{ value: '', label: '— None —' }, ...options];
        if (withNone.every((o) => o.value !== String(instance[key] ?? ''))) {
          withNone.push({ value: String(instance[key] ?? ''), label: `${instance[key]} (missing)` });
        }
        const field = selectField({
          value: String(instance[key] ?? ''),
          options: withNone,
          onChange: (v) => {
            instance[key] = v;
            editor.touch();
            editor.forceRedraw();
            editor.commitProp(entity, typeName, key, before);
          },
        });
        return this.propRow(label, field.root);
      }
      case 'entity':
        return null;
      default:
        return null;
    }
  }

  private propRow(label: string, control: HTMLElement, hint?: string): HTMLElement {
    return h(
      'div',
      { class: 'prop-row' },
      h('span', { class: 'prop-label', text: label, title: hint ?? label }),
      h('div', { class: 'prop-control' }, control),
    );
  }

  private makeSection(title: string, iconName?: string): Section {
    return section(title, { icon: iconName });
  }

  private openAddComponentMenu(entity: Entity, e: MouseEvent): void {
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const items: MenuItem[] = allComponentClasses()
      .filter((cls) => !this.editor.engine.world.hasType(entity, cls.typeName))
      .map((cls) => ({
        label: componentLabel(cls),
        icon: this.componentIcon(cls.typeName),
        onClick: () => this.editor.addComponent(entity, cls.typeName),
      }));
    contextMenu(items, rect.left, rect.bottom + 4);
  }

  private entityIcon(entity: Entity): string {
    const world = this.editor.engine.world;
    if (world.hasType(entity, 'Camera')) return 'camera';
    if (world.hasType(entity, 'SpotLight') || world.hasType(entity, 'PointLight')) return 'light';
    if (world.hasType(entity, 'ScriptComponent')) return 'script';
    if (world.hasType(entity, 'MeshRenderer')) return 'cube';
    return 'dot';
  }

  private componentIcon(typeName: string): string {
    switch (typeName) {
      case 'MeshRenderer':
        return 'cube';
      case 'Camera':
        return 'camera';
      case 'PointLight':
      case 'SpotLight':
        return 'light';
      case 'RigidBody':
      case 'BoxCollider':
      case 'SphereCollider':
      case 'CapsuleCollider':
        return 'physics';
      case 'ScriptComponent':
        return 'script';
      case 'AudioSource':
        return 'sparkle';
      case 'AnimationPlayer':
        return 'film';
      default:
        return 'settings';
    }
  }

  // -------------------------------------------------------------- material

  private renderMaterial(): void {
    const editor = this.editor;
    const material = editor.getSelectedMaterial();
    if (!material) {
      editor.selectedMaterial = null;
      this.refresh();
      return;
    }
    const m = material;

    const nameInput = h('input', {
      class: 'entity-name-input',
      type: 'text',
      value: m.name,
      spellcheck: false,
    }) as HTMLInputElement;
    nameInput.addEventListener('change', () => {
      m.name = nameInput.value;
      editor.touch();
      editor.refreshAssets();
    });

    this.content.appendChild(
      h(
        'div',
        { class: 'entity-header' },
        h('div', { class: 'material-swatch', style: { background: m.albedo.toHex() } }),
        h('div', { class: 'entity-title' }, nameInput, h('div', { class: 'entity-meta' }, h('span', { text: m.id }), h('span', { class: 'dot-sep' }), h('span', { text: 'Material' }))),
        h('button', { class: 'icon-btn', title: 'Close material', on: { click: () => editor.selectMaterial(null) } }, icon('close', 14)),
      ),
    );

    const sec = section('Surface', { icon: 'material' });
    sec.body.appendChild(
      this.propRow(
        'Albedo',
        colorField({
          value: m.albedo,
          onChange: (c) => {
            m.albedo.copy(c);
            editor.touch();
            editor.forceRedraw();
          },
        }).root,
      ),
    );
    sec.body.appendChild(
      this.propRow(
        'Metallic',
        sliderField({
          value: m.metallic,
          min: 0,
          max: 1,
          onChange: (v) => {
            m.metallic = v;
            editor.forceRedraw();
          },
          onCommit: () => editor.touch(),
        }).root,
      ),
    );
    sec.body.appendChild(
      this.propRow(
        'Roughness',
        sliderField({
          value: m.roughness,
          min: 0.04,
          max: 1,
          onChange: (v) => {
            m.roughness = v;
            editor.forceRedraw();
          },
          onCommit: () => editor.touch(),
        }).root,
      ),
    );
    sec.body.appendChild(
      this.propRow(
        'Emissive',
        colorField({
          value: m.emissive,
          onChange: (c) => {
            m.emissive.copy(c);
            editor.forceRedraw();
          },
          onCommit: () => editor.touch(),
        }).root,
      ),
    );
    sec.body.appendChild(
      this.propRow(
        'Emission',
        sliderField({
          value: m.emissiveStrength,
          min: 0,
          max: 30,
          onChange: (v) => {
            m.emissiveStrength = v;
            editor.forceRedraw();
          },
          onCommit: () => editor.touch(),
        }).root,
      ),
    );
    this.content.appendChild(sec.root);

    const texSec = section('Textures', { icon: 'texture' });
    const textures = editor.getTextureOptions();
    const texRow = (label: string, key: 'albedoTexture' | 'normalTexture' | 'roughnessTexture') => {
      const select = selectField({
        value: m[key],
        options: [{ value: '', label: '— None —' }, ...textures],
        onChange: (v) => {
          m[key] = v;
          editor.forceRedraw();
          editor.touch();
        },
      });
      texSec.body.appendChild(this.propRow(label, select.root));
    };
    texRow('Albedo Map', 'albedoTexture');
    texRow('Normal Map', 'normalTexture');
    texRow('Roughness Map', 'roughnessTexture');
    texSec.body.appendChild(
      this.propRow(
        'UV Scale',
        (() => {
          const row = h('div', { class: 'vec2-row' });
          for (const axis of ['x', 'y'] as const) {
            row.appendChild(
              numberField({
                value: m.uvScale[axis],
                step: 0.1,
                label: axis.toUpperCase(),
                onChange: (v) => {
                  m.uvScale[axis] = v;
                  editor.forceRedraw();
                },
                onCommit: () => editor.touch(),
              }).root,
            );
          }
          return row;
        })(),
      ),
    );
    texSec.body.appendChild(
      this.propRow(
        'Normal Strength',
        numberField({
          value: m.normalStrength,
          step: 0.05,
          min: 0,
          max: 4,
          onChange: (v) => {
            m.normalStrength = v;
            editor.forceRedraw();
          },
          onCommit: () => editor.touch(),
        }).root,
      ),
    );
    this.content.appendChild(texSec.root);

    const renderSec = section('Rendering', { icon: 'settings' });
    renderSec.body.appendChild(
      this.propRow(
        'Opacity',
        sliderField({
          value: m.opacity,
          min: 0,
          max: 1,
          onChange: (v) => {
            m.opacity = v;
            editor.forceRedraw();
          },
          onCommit: () => editor.touch(),
        }).root,
      ),
    );
    const toggles: Array<[string, keyof Material]> = [
      ['Transparent', 'transparent'],
      ['Double Sided', 'doubleSided'],
      ['Unlit', 'unlit'],
      ['Cast Shadows', 'castShadow'],
    ];
    for (const [label, key] of toggles) {
      renderSec.body.appendChild(
        this.propRow(
          label,
          toggleField({
            value: Boolean(m[key]),
            onChange: (v) => {
              (m as any)[key] = v;
              editor.forceRedraw();
              editor.touch();
            },
          }).root,
        ),
      );
    }
    this.content.appendChild(renderSec.root);

    const actions = h(
      'div',
      { class: 'material-actions' },
      h('button', {
        class: 'btn btn-primary',
        text: 'Assign to Selection',
        on: { click: () => editor.assignMaterial(m.id) },
      }),
      h('button', {
        class: 'btn btn-ghost',
        text: 'Duplicate',
        on: { click: () => editor.duplicateMaterial(m.id) },
      }),
      h('button', {
        class: 'btn btn-ghost',
        text: 'Close',
        on: { click: () => editor.selectMaterial(null) },
      }),
    );
    this.content.appendChild(actions);
  }

  // ----------------------------------------------------------- environment

  private renderEnvironment(): void {
    const editor = this.editor;
    const settings = editor.engine.world.settings;
    const anchor = h('div', { class: 'env-anchor', dataset: { envAnchor: '1' } });
    this.content.appendChild(anchor);

    this.content.appendChild(
      h(
        'div',
        { class: 'entity-header scene-header' },
        h('div', { class: 'entity-icon' }, icon('sun', 18)),
        h('div', { class: 'entity-title' }, h('div', { class: 'scene-name', text: editor.engine.world.name }), h('div', { class: 'entity-meta' }, h('span', { text: `${editor.engine.world.entityCount} entities` }), h('span', { class: 'dot-sep' }), h('span', { text: 'Scene environment' }))),
      ),
    );

    const sky = section('Sky & Sun', { icon: 'sun' });
    const sunDir = vec3Field({
      value: settings.sky.sunDirection,
      step: 0.02,
      precision: 2,
      onChange: (v) => {
        settings.sky.sunDirection.copy(v).normalize();
        editor.forceRedraw();
      },
      onCommit: () => editor.touch(),
    });
    sky.body.appendChild(this.propRow('Sun Direction', sunDir.root, 'Direction the light travels'));
    sky.body.appendChild(this.propRow('Sun Color', colorField({
      value: settings.sky.sunColor,
      onChange: (c) => {
        settings.sky.sunColor.copy(c);
        editor.forceRedraw();
      },
    }).root));
    sky.body.appendChild(this.propRow('Sun Intensity', numberField({
      value: settings.sky.sunIntensity,
      step: 0.1,
      min: 0,
      max: 40,
      onChange: (v) => {
        settings.sky.sunIntensity = v;
        editor.forceRedraw();
      },
      onCommit: () => editor.touch(),
    }).root));
    sky.body.appendChild(this.propRow('Sun Size', sliderField({
      value: settings.sky.sunSize,
      min: 0.004,
      max: 0.12,
      step: 0.002,
      onChange: (v) => {
        settings.sky.sunSize = v;
        editor.forceRedraw();
      },
    }).root));
    sky.body.appendChild(this.propRow('Sky Zenith', colorField({
      value: settings.sky.skyTop,
      onChange: (c) => {
        settings.sky.skyTop.copy(c);
        editor.forceRedraw();
      },
    }).root));
    sky.body.appendChild(this.propRow('Sky Horizon', colorField({
      value: settings.sky.skyHorizon,
      onChange: (c) => {
        settings.sky.skyHorizon.copy(c);
        editor.forceRedraw();
      },
    }).root));
    sky.body.appendChild(this.propRow('Ground Bounce', colorField({
      value: settings.sky.groundColor,
      onChange: (c) => {
        settings.sky.groundColor.copy(c);
        editor.forceRedraw();
      },
    }).root));
    sky.body.appendChild(this.propRow('Ambient', sliderField({
      value: settings.sky.ambient,
      min: 0,
      max: 2,
      onChange: (v) => {
        settings.sky.ambient = v;
        editor.forceRedraw();
      },
    }).root));
    sky.body.appendChild(this.propRow('Haze', sliderField({
      value: settings.sky.haze,
      min: 0,
      max: 1,
      onChange: (v) => {
        settings.sky.haze = v;
        editor.forceRedraw();
      },
    }).root));
    this.content.appendChild(sky.root);

    const fog = section('Fog', { icon: 'sparkle', collapsed: true });
    fog.body.appendChild(this.propRow('Enabled', toggleField({
      value: settings.fog.enabled,
      onChange: (v) => {
        settings.fog.enabled = v;
        editor.forceRedraw();
        editor.touch();
      },
    }).root));
    fog.body.appendChild(this.propRow('Color', colorField({
      value: settings.fog.color,
      onChange: (c) => {
        settings.fog.color.copy(c);
        editor.forceRedraw();
      },
    }).root));
    fog.body.appendChild(this.propRow('Density', sliderField({
      value: settings.fog.density,
      min: 0,
      max: 0.06,
      step: 0.0005,
      onChange: (v) => {
        settings.fog.density = v;
        editor.forceRedraw();
      },
    }).root));
    fog.body.appendChild(this.propRow('Height Falloff', sliderField({
      value: settings.fog.heightFalloff,
      min: 0,
      max: 1,
      onChange: (v) => {
        settings.fog.heightFalloff = v;
        editor.forceRedraw();
      },
    }).root));
    this.content.appendChild(fog.root);

    const shadows = section('Shadows', { icon: 'light', collapsed: true });
    shadows.body.appendChild(this.propRow('Enabled', toggleField({
      value: settings.shadows.enabled,
      onChange: (v) => {
        settings.shadows.enabled = v;
        editor.forceRedraw();
      },
    }).root));
    shadows.body.appendChild(this.propRow('Distance', numberField({
      value: settings.shadows.distance,
      step: 1,
      min: 2,
      max: 300,
      onChange: (v) => {
        settings.shadows.distance = v;
        editor.forceRedraw();
      },
    }).root));
    shadows.body.appendChild(this.propRow('Bias', numberField({
      value: settings.shadows.bias,
      step: 0.0001,
      precision: 5,
      min: 0,
      max: 0.01,
      onChange: (v) => {
        settings.shadows.bias = v;
        editor.forceRedraw();
      },
    }).root));
    shadows.body.appendChild(this.propRow('Softness', sliderField({
      value: settings.shadows.softness,
      min: 0.4,
      max: 4,
      step: 0.05,
      onChange: (v) => {
        settings.shadows.softness = v;
        editor.forceRedraw();
      },
    }).root));
    this.content.appendChild(shadows.root);

    const post = section('Post Processing', { icon: 'sparkle', collapsed: true });
    post.body.appendChild(this.propRow('Bloom', toggleField({
      value: settings.post.bloom,
      onChange: (v) => {
        settings.post.bloom = v;
        editor.forceRedraw();
      },
    }).root));
    post.body.appendChild(this.propRow('Bloom Intensity', sliderField({
      value: settings.post.bloomIntensity,
      min: 0,
      max: 3,
      onChange: (v) => {
        settings.post.bloomIntensity = v;
        editor.forceRedraw();
      },
    }).root));
    post.body.appendChild(this.propRow('Bloom Threshold', sliderField({
      value: settings.post.bloomThreshold,
      min: 0,
      max: 4,
      onChange: (v) => {
        settings.post.bloomThreshold = v;
        editor.forceRedraw();
      },
    }).root));
    post.body.appendChild(this.propRow('Exposure', sliderField({
      value: settings.post.exposure,
      min: 0.1,
      max: 3,
      onChange: (v) => {
        settings.post.exposure = v;
        editor.forceRedraw();
      },
    }).root));
    post.body.appendChild(this.propRow('Vignette', sliderField({
      value: settings.post.vignette,
      min: 0,
      max: 1,
      onChange: (v) => {
        settings.post.vignette = v;
        editor.forceRedraw();
      },
    }).root));
    post.body.appendChild(this.propRow('Saturation', sliderField({
      value: settings.post.saturation,
      min: 0,
      max: 2,
      onChange: (v) => {
        settings.post.saturation = v;
        editor.forceRedraw();
      },
    }).root));
    post.body.appendChild(this.propRow('Tone Mapping', selectField({
      value: settings.post.toneMapping,
      options: [
        { value: 'aces', label: 'ACES Filmic' },
        { value: 'reinhard', label: 'Reinhard' },
        { value: 'linear', label: 'Linear' },
      ],
      onChange: (v) => {
        settings.post.toneMapping = v as any;
        editor.forceRedraw();
      },
    }).root));
    post.body.appendChild(this.propRow('FXAA', toggleField({
      value: settings.post.fxaa,
      onChange: (v) => {
        settings.post.fxaa = v;
        editor.forceRedraw();
      },
    }).root));
    this.content.appendChild(post.root);

    const physics = section('Physics', { icon: 'physics', collapsed: true });
    physics.body.appendChild(this.propRow('Gravity', vec3Field({
      value: settings.gravity,
      step: 0.1,
      onChange: (v) => {
        settings.gravity.copy(v);
        editor.touch();
      },
    }).root));
    physics.body.appendChild(h('p', { class: 'hint', text: `${editor.engine.physics.bodyCount} rigid bodies · ${editor.engine.physics.contactCount} contacts` }));
    this.content.appendChild(physics.root);
  }
}
