# Specs moved

Feature files now live next to the package they test, mirroring GTS-Play:

- `packages/<pkg>/test/features/<name>.feature`
- `packages/<pkg>/test/step-definitions/<name>.steps.ts` (strictly same name)

The repository-root `specs/` directory no longer holds feature files.
