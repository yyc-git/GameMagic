export interface ModuleManifest {
  id: string;
  kind: string;
  layer: string;
  version: string;
  protocol: string;
  protocolRange: string;
  format: "esm";
  entry: string;
  exports: string[];
  permissions: string[];
  params?: Record<string, unknown>;
  ui?: { action?: boolean; panel?: string | null };
}
