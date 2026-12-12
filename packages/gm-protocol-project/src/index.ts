/**
 * `platform.project` contract: asset instantiation and scaffold checks. These
 * shapes describe how a project is created from a template asset, which is a
 * project-kind concern rather than a shared protocol primitive.
 */

/** One asset package discovered under `asset-lib/<kind>/<dir>/asset.json`. */
export interface AssetPackage {
  id: string;
  kind: string;
  version: string;
  label: string;
  dir: string;
  entry: string;
  meta: Record<string, unknown>;
}

/** Files a freshly instantiated scaffold must contain. */
export interface ScaffoldSpec {
  files: string[];
}

/** Result of instantiating a template asset into a project. */
export interface AssetInstantiation {
  assetId: string;
  files: number;
  replacedFiles?: number;
  placeholders?: string[];
}
