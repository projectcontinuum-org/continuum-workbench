import type { IWorkflow } from '@continuum/core';
import type { ContinuumWorkflowModel } from '../generated/api-server';

// Compile-time guards. `yarn test` type-checks the specs with tsconfig.test.json (the main tsconfig excludes
// `*.spec.ts`), so these fail the test run if the generated client or the editor's workflow type drift: the workflow
// the platform accepts has no client-chosen id and a required numeric format version, and the editor's workflow type
// says the same. There is deliberately no runtime test: nothing here executes.
type Expect<T extends true> = T;
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;
export type PlatformWorkflowHasNoId = Expect<Equal<'id' extends keyof ContinuumWorkflowModel ? true : false, false>>;
export type EditorWorkflowHasNoId = Expect<Equal<'id' extends keyof IWorkflow ? true : false, false>>;
export type PlatformVersionIsRequiredNumber = Expect<Equal<ContinuumWorkflowModel['version'], number>>;
export type EditorVersionIsRequiredNumber = Expect<Equal<IWorkflow['version'], number>>;
// The smallest workflow the platform accepts is a name and a version.
export const smallestAcceptedWorkflow: ContinuumWorkflowModel = { name: 'a.cwf', version: 1 };
