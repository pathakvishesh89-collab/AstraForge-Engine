import { Mat4, Quat, Vec3 } from '@astra/math';
import { registerComponent, type ComponentClass, type PropertySchema } from './component';

const schema: PropertySchema = {
  position: { type: 'vec3', default: [0, 0, 0], label: 'Position' },
  rotation: { type: 'quat', default: [0, 0, 0, 1], label: 'Rotation' },
  scale: { type: 'vec3', default: [1, 1, 1], label: 'Scale' },
};

/**
 * Local transform plus cached matrices. Components and scripts mutate
 * `position` / `rotation` / `scale` directly; matrices are rebuilt every frame
 * by the transform pass, so no dirty bookkeeping is required from callers.
 */
export class Transform {
  static readonly typeName = 'Transform';
  static readonly schema = schema;
  static readonly hidden = true;
  static readonly label = 'Transform';

  position = new Vec3();
  rotation = new Quat();
  scale = new Vec3(1, 1, 1);

  localMatrix = new Mat4();
  worldMatrix = new Mat4();
  localDirty = true;
  worldDirty = true;

  markDirty(): void {
    this.localDirty = true;
    this.worldDirty = true;
  }

  setPosition(x: number, y: number, z: number): this {
    this.position.set(x, y, z);
    this.localDirty = true;
    this.worldDirty = true;
    return this;
  }

  setRotationEuler(xDeg: number, yDeg: number, zDeg: number): this {
    this.rotation.copy(Quat.fromEulerDegrees(xDeg, yDeg, zDeg));
    this.localDirty = true;
    this.worldDirty = true;
    return this;
  }

  setScale(x: number, y: number, z: number): this {
    this.scale.set(x, y, z);
    this.localDirty = true;
    this.worldDirty = true;
    return this;
  }

  getWorldPosition(out = new Vec3()): Vec3 {
    return this.worldMatrix.getTranslation(out);
  }

  getWorldRotation(out = new Quat()): Quat {
    return this.worldMatrix.getRotation(out);
  }

  getForward(out = new Vec3()): Vec3 {
    return this.worldMatrix.transformDirection(new Vec3(0, 0, -1), out).normalize();
  }

  getRight(out = new Vec3()): Vec3 {
    return this.worldMatrix.transformDirection(new Vec3(1, 0, 0), out).normalize();
  }

  getUp(out = new Vec3()): Vec3 {
    return this.worldMatrix.transformDirection(new Vec3(0, 1, 0), out).normalize();
  }
}

registerComponent('Transform', Transform as unknown as ComponentClass<any>);

/** Rebuild local and world matrices for every entity, parents before children. */
export function updateWorldTransforms(world: {
  getRoots(): number[];
  getChildren(e: number): number[];
  get<T>(e: number, type: ComponentClass<T>): T | undefined;
}): void {
  const visit = (entity: number, parentWorld: Mat4 | null) => {
    const t = world.get(entity, Transform);
    let nextParent = parentWorld;
    if (t) {
      Mat4.compose(t.position, t.rotation, t.scale, t.localMatrix);
      if (parentWorld) t.worldMatrix.multiplyMatrices(parentWorld, t.localMatrix);
      else t.worldMatrix.copy(t.localMatrix);
      t.localDirty = false;
      t.worldDirty = false;
      nextParent = t.worldMatrix;
    }
    for (const child of world.getChildren(entity)) visit(child, nextParent);
  };
  for (const root of world.getRoots()) visit(root, null);
}
