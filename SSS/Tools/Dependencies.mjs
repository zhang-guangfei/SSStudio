// Resolve ESM packages from SSS's locked dependency tree for standalone tools.
export const loadDependency = name => import(name);
