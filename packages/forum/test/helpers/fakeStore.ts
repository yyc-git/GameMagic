/**
 * Shared types for the in-memory CloudBase DB mocks used by BDD steps.
 *
 * These replace the previous broad `any` annotations with named, reusable
 * shapes. A stored document always has an `_id`; the remaining fields vary per
 * collection, so they stay `unknown` and are narrowed at the access site.
 */

export interface FakeDoc {
    _id?: string;
    [key: string]: unknown;
}

export type FakeStore = Record<string, FakeDoc[]>;

/** A field comparison operator produced by the mocked `db.command` helpers. */
export interface QueryOperator {
    __neq?: unknown;
    __eq?: unknown;
    __gt?: number | string;
    __gte?: number | string;
    __lt?: number | string;
    __lte?: number | string;
    __in?: unknown[];
    __nin?: unknown[];
    __and?: QueryOperator[];
    __or?: QueryOperator[];
}

/** A single row of a jest-cucumber data table (header -> value). */
export type DataTableRow = Record<string, string>;

/** Result shape captured from createPost / createComment in write-guard tests. */
export interface CreatedDoc {
    _id?: string;
    title?: string;
}
