import type { PlatformModuleDefinition } from "gm-protocol";
import { isKnownOp } from "./ops";

export interface ValidationIssue {
  path: string;
  message: string;
}

export interface DefinitionValidation {
  ok: boolean;
  code?: string;
  errors: ValidationIssue[];
}

export interface ParamsValidation {
  ok: boolean;
  errors: ValidationIssue[];
  value: unknown;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function cloneDefault(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(cloneDefault);
  }
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      out[key] = cloneDefault(item);
    }
    return out;
  }
  return value;
}

/**
 * Load-time check for a merged module definition. A definition needs a kind,
 * a non-empty step list, and every step op must exist in the runtime registry.
 */
export function validateDefinition(def: unknown): DefinitionValidation {
  const errors: ValidationIssue[] = [];
  if (!isPlainObject(def)) {
    return {
      ok: false,
      code: "E_INVALID_MODULE",
      errors: [{ path: "", message: "模组定义必须是对象" }]
    };
  }
  const candidate = def as unknown as Partial<PlatformModuleDefinition>;

  if (typeof candidate.kind !== "string" || candidate.kind.length === 0) {
    errors.push({ path: "kind", message: "缺少 kind" });
  }
  if (!Array.isArray(candidate.steps) || candidate.steps.length === 0) {
    errors.push({ path: "steps", message: "缺少 steps" });
  } else {
    const seen = new Set<string>();
    candidate.steps.forEach((step, index) => {
      const path = `steps[${index}]`;
      if (!step || typeof step !== "object") {
        errors.push({ path, message: "步骤必须是对象" });
        return;
      }
      if (typeof step.id !== "string" || step.id.length === 0) {
        errors.push({ path: `${path}.id`, message: "缺少步骤 id" });
      } else if (seen.has(step.id)) {
        errors.push({ path: `${path}.id`, message: `步骤 id 重复: ${step.id}` });
      } else {
        seen.add(step.id);
      }
      if (typeof step.title !== "string" || step.title.length === 0) {
        errors.push({ path: `${path}.title`, message: "缺少步骤 title" });
      }
      if (typeof step.op !== "string" || step.op.length === 0) {
        errors.push({ path: `${path}.op`, message: "缺少步骤 op" });
      } else if (!isKnownOp(step.op)) {
        errors.push({ path: `${path}.op`, message: `未知步骤 op: ${step.op}` });
      }
    });
  }

  return { ok: errors.length === 0, code: errors.length ? "E_INVALID_MODULE" : undefined, errors };
}

function issue(errors: ValidationIssue[], path: string, message: string): void {
  errors.push({ path, message });
}

function validateNode(
  schema: unknown,
  value: unknown,
  path: string,
  errors: ValidationIssue[]
): unknown {
  if (!isPlainObject(schema)) {
    return value;
  }
  if (value === undefined) {
    if ("default" in schema) {
      return cloneDefault(schema.default);
    }
    return undefined;
  }

  let next = value;
  const type = schema.type;

  if (type === "object") {
    if (!isPlainObject(next)) {
      issue(errors, path, "必须是对象");
      return next;
    }
    const properties = isPlainObject(schema.properties) ? schema.properties : {};
    const out: Record<string, unknown> = {};
    for (const [key, childSchema] of Object.entries(properties)) {
      const child = validateNode(
        childSchema,
        next[key],
        path ? `${path}.${key}` : key,
        errors
      );
      if (child !== undefined) {
        out[key] = child;
      }
    }
    for (const [key, item] of Object.entries(next)) {
      if (Object.prototype.hasOwnProperty.call(properties, key)) {
        continue;
      }
      if (schema.additionalProperties === false) {
        issue(errors, path ? `${path}.${key}` : key, "不允许未知参数");
      } else if (isPlainObject(schema.additionalProperties)) {
        out[key] = validateNode(
          schema.additionalProperties,
          item,
          path ? `${path}.${key}` : key,
          errors
        );
      } else {
        out[key] = item;
      }
    }
    const required = Array.isArray(schema.required) ? schema.required : [];
    for (const name of required) {
      if (typeof name === "string" && out[name] === undefined) {
        issue(errors, path ? `${path}.${name}` : name, `缺少必填参数 ${name}`);
      }
    }
    return out;
  }

  if (type === "array") {
    if (!Array.isArray(next)) {
      issue(errors, path, "必须是数组");
      return next;
    }
    if (isPlainObject(schema.items)) {
      return next.map((item, index) =>
        validateNode(schema.items, item, `${path}[${index}]`, errors)
      );
    }
    return next;
  }

  if (type === "string") {
    if (typeof next !== "string") {
      issue(errors, path, "必须是字符串");
      return next;
    }
    if (typeof schema.minLength === "number" && next.length < schema.minLength) {
      issue(errors, path, `长度不能少于 ${schema.minLength}`);
    }
    if (typeof schema.maxLength === "number" && next.length > schema.maxLength) {
      issue(errors, path, `长度不能超过 ${schema.maxLength}`);
    }
    if (typeof schema.pattern === "string" && !new RegExp(schema.pattern).test(next)) {
      issue(errors, path, `不匹配模式 ${schema.pattern}`);
    }
  } else if (type === "number") {
    if (typeof next !== "number" || !Number.isFinite(next)) {
      issue(errors, path, "必须是数字");
      return next;
    }
    if (typeof schema.minimum === "number" && next < schema.minimum) {
      issue(errors, path, `不能小于 ${schema.minimum}`);
    }
    if (typeof schema.maximum === "number" && next > schema.maximum) {
      issue(errors, path, `不能大于 ${schema.maximum}`);
    }
  } else if (type === "boolean") {
    if (typeof next !== "boolean") {
      issue(errors, path, "必须是布尔值");
      return next;
    }
  }

  if (Array.isArray(schema.enum) && !schema.enum.includes(next as never)) {
    issue(errors, path, `必须是 ${schema.enum.join("/")} 之一`);
  }
  return next;
}

/**
 * Validate caller params against the module's JSON Schema subset and apply
 * property defaults. Unknown fields are rejected when `additionalProperties`
 * is false.
 */
export function validateParams(schema: unknown, input: unknown): ParamsValidation {
  const errors: ValidationIssue[] = [];
  if (!isPlainObject(schema)) {
    return { ok: true, errors, value: input ?? {} };
  }
  const base = input === undefined && schema.type === "object" ? {} : input;
  const value = validateNode(schema, base, "", errors);
  return { ok: errors.length === 0, errors, value };
}
