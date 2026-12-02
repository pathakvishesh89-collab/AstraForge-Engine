import { Color, Quat, Vec2, Vec3, Vec4 } from '@astra/math';

export type PropertyType =
  | 'number'
  | 'integer'
  | 'boolean'
  | 'string'
  | 'text'
  | 'vec2'
  | 'vec3'
  | 'vec4'
  | 'quat'
  | 'euler'
  | 'color'
  | 'asset'
  | 'enum'
  | 'entity';

export interface SelectOption {
  value: string | number;
  label: string;
}

export interface PropertyDef {
  type: PropertyType;
  default: unknown;
  label?: string;
  min?: number;
  max?: number;
  step?: number;
  options?: SelectOption[];
  /** For `asset` properties: which asset kinds to offer. */
  assetType?: 'mesh' | 'material' | 'texture' | 'scene' | 'script' | 'audio' | 'any';
  hidden?: boolean;
  readonly?: boolean;
  tooltip?: string;
  unit?: string;
  /** Group properties are rendered under collapsible headers. */
  group?: string;
}

export type PropertySchema = Record<string, PropertyDef>;

export type ComponentInstance = Record<string, any>;

export interface ComponentClass<T = ComponentInstance> {
  new (): T;
  readonly typeName: string;
  readonly schema: PropertySchema;
  /** Built-in components (Transform) are not offered in "Add Component". */
  readonly hidden?: boolean;
  /** Singular label for menus. */
  readonly label?: string;
}

export function propDefault(def: PropertyDef): unknown {
  const d = def.default;
  switch (def.type) {
    case 'vec2':
      return Array.isArray(d) ? new Vec2(d[0], d[1]) : new Vec2();
    case 'vec3':
      return Array.isArray(d) ? new Vec3(d[0], d[1], d[2]) : new Vec3();
    case 'vec4':
      return Array.isArray(d) ? new Vec4(d[0], d[1], d[2], d[3]) : new Vec4();
    case 'quat':
      return Array.isArray(d) ? new Quat(d[0], d[1], d[2], d[3]) : new Quat();
    case 'euler':
      return Array.isArray(d) ? new Vec3(d[0], d[1], d[2]) : new Vec3();
    case 'color':
      if (typeof d === 'string') return Color.fromSrgbHex(d);
      if (Array.isArray(d)) return new Color(d[0], d[1], d[2], d[3] ?? 1);
      return new Color(1, 1, 1, 1);
    case 'number':
    case 'integer':
      return typeof d === 'number' ? d : 0;
    case 'boolean':
      return Boolean(d);
    case 'string':
    case 'text':
    case 'asset':
      return typeof d === 'string' ? d : '';
    case 'enum':
      return d ?? def.options?.[0]?.value ?? '';
    case 'entity':
      return d ?? null;
    default:
      return d;
  }
}

export function clonePropValue(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'object') {
    if (typeof (value as any).clone === 'function') return (value as any).clone();
    return JSON.parse(JSON.stringify(value));
  }
  return value;
}

/** Create a component class from a schema so component definitions stay declarative. */
export function defineComponent<T extends ComponentInstance>(
  typeName: string,
  schema: PropertySchema,
  opts: { label?: string; hidden?: boolean } = {},
): ComponentClass<T> {
  const cls = class {
    constructor() {
      for (const key of Object.keys(schema)) {
        (this as any)[key] = propDefault(schema[key]);
      }
    }
  } as unknown as ComponentClass<T>;
  Object.defineProperty(cls, 'typeName', { value: typeName, enumerable: true });
  Object.defineProperty(cls, 'schema', { value: schema, enumerable: true });
  if (opts.hidden) Object.defineProperty(cls, 'hidden', { value: true });
  if (opts.label) Object.defineProperty(cls, 'label', { value: opts.label });
  registerComponent(typeName, cls);
  return cls;
}

const registry = new Map<string, ComponentClass<any>>();

export function registerComponent(typeName: string, cls: ComponentClass<any>): void {
  registry.set(typeName, cls);
}

export function getComponentClass(typeName: string): ComponentClass<any> | undefined {
  return registry.get(typeName);
}

export function allComponentClasses(includeHidden = false): ComponentClass<any>[] {
  return Array.from(registry.values())
    .filter((c) => includeHidden || !c.hidden)
    .sort((a, b) => a.typeName.localeCompare(b.typeName));
}

export function componentLabel(cls: ComponentClass<any>): string {
  return cls.label ?? cls.typeName;
}

/** Value → JSON-safe representation, driven by the property schema. */
export function propToJson(def: PropertyDef, value: unknown): unknown {
  if (value === undefined || value === null) return null;
  switch (def.type) {
    case 'vec2':
      return [(value as Vec2).x, (value as Vec2).y];
    case 'vec3':
    case 'euler':
      return [(value as Vec3).x, (value as Vec3).y, (value as Vec3).z];
    case 'vec4':
      return [(value as Vec4).x, (value as Vec4).y, (value as Vec4).z, (value as Vec4).w];
    case 'quat':
      return [(value as Quat).x, (value as Quat).y, (value as Quat).z, (value as Quat).w];
    case 'color': {
      const c = value as Color;
      return [c.r, c.g, c.b, c.a];
    }
    case 'number':
    case 'integer':
      return Number(value);
    case 'boolean':
      return Boolean(value);
    case 'string':
    case 'text':
    case 'asset':
    case 'enum':
      return value;
    case 'entity':
      return (value as { id?: number } | null)?.id ?? null;
    default:
      return value;
  }
}

/** JSON → value using the property definition as the type source. */
export function propFromJson(def: PropertyDef, json: unknown): unknown {
  if (json === null || json === undefined) return propDefault(def);
  switch (def.type) {
    case 'vec2': {
      const a = json as number[];
      return new Vec2(a[0] ?? 0, a[1] ?? 0);
    }
    case 'vec3':
    case 'euler': {
      const a = json as number[];
      return new Vec3(a[0] ?? 0, a[1] ?? 0, a[2] ?? 0);
    }
    case 'vec4': {
      const a = json as number[];
      return new Vec4(a[0] ?? 0, a[1] ?? 0, a[2] ?? 0, a[3] ?? 0);
    }
    case 'quat': {
      const a = json as number[];
      return new Quat(a[0] ?? 0, a[1] ?? 0, a[2] ?? 0, a[3] ?? 1);
    }
    case 'color': {
      const a = json as number[];
      return new Color(a[0] ?? 1, a[1] ?? 1, a[2] ?? 1, a[3] ?? 1);
    }
    case 'number':
    case 'integer':
      return Number(json);
    case 'boolean':
      return Boolean(json);
    case 'string':
    case 'text':
    case 'asset':
    case 'enum':
      return String(json);
    case 'entity':
      return json;
    default:
      return json;
  }
}
