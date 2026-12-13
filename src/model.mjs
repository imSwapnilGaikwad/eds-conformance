/**
 * Parses AEM Universal Editor xwalk block model files (`_<block>.json`).
 *
 * A combined model file carries three arrays:
 *   definitions[] - what the author sees in the component picker; the
 *                   xwalk template points at a model id and a filter id
 *   models[]      - the field schema; each field becomes an authorable control
 *   filters[]     - which child components may be dropped into a container
 */

/** Field components that carry authored content into the DOM. */
const CONTENT_COMPONENTS = new Set([
  'text',
  'textarea',
  'richtext',
  'reference',
  'aem-content',
  'aem-content-fragment',
  'aem-experience-fragment',
  'aem-tag',
  'select',
  'multiselect',
  'number',
  'date-time',
  'boolean',
  'checkbox-group',
  'radio-group',
]);

/** Field names that configure the block rather than fill a content cell. */
const CONFIG_FIELD_NAMES = new Set(['classes', 'id', 'name']);

export function isConfigField(field) {
  if (!field?.name) return true;
  if (CONFIG_FIELD_NAMES.has(field.name)) return true;
  // `classes` variants: classes_layout, classesTheme, etc.
  if (/^classes[_A-Z-]/.test(field.name)) return true;
  return false;
}

/**
 * The cells xwalk renders for these fields, in order: a field named
 * <base>Alt/Title/Type/MimeType/Text folds into <base>'s cell when <base> is a
 * field, and fields named <group>_<x> share one cell per group.
 */
function cellNames(fields) {
  const names = new Set(fields.map((f) => f.name));
  const cells = [];
  for (const { name } of fields) {
    const base = name.match(/^(.+?)(Alt|Title|Type|MimeType|Text)$/)?.[1];
    if (base && names.has(base)) continue;
    const cell = name.includes('_') ? `${name.split('_')[0]}_*` : name;
    if (!cells.includes(cell)) cells.push(cell);
  }
  return cells;
}

function collectClassOptions(options, out = []) {
  if (!Array.isArray(options)) return out;
  for (const opt of options) {
    if (opt == null) continue;
    if (typeof opt === 'string') {
      out.push(opt);
    } else if (Array.isArray(opt.children)) {
      // grouped option category -> recurse into children
      collectClassOptions(opt.children, out);
    } else if (opt.value != null) {
      // a value may be a space-separated class list
      String(opt.value)
        .split(/\s+/)
        .filter(Boolean)
        .forEach((v) => out.push(v));
    }
  }
  return out;
}

/**
 * @param {object} raw parsed JSON of `_<block>.json`
 * @param {string} blockName folder name, used to pick the primary model
 */
export function parseModel(raw, blockName) {
  const definitions = Array.isArray(raw?.definitions) ? raw.definitions : [];
  const models = Array.isArray(raw?.models) ? raw.models : [];
  const filters = Array.isArray(raw?.filters) ? raw.filters : [];

  // The primary model is the one the block's own definition points at, falling
  // back to an id match on the folder name, then to the first model present.
  const ownDefinition =
    definitions.find((d) => d?.id === blockName) ||
    definitions.find(
      (d) => d?.plugins?.xwalk?.page?.template?.model === blockName,
    ) ||
    definitions[0];

  const templateModelId = ownDefinition?.plugins?.xwalk?.page?.template?.model;
  const templateFilterId = ownDefinition?.plugins?.xwalk?.page?.template?.filter;

  const primaryModel =
    models.find((m) => m?.id === templateModelId) ||
    models.find((m) => m?.id === blockName) ||
    models[0];

  const allFields = Array.isArray(primaryModel?.fields)
    ? primaryModel.fields
    : [];

  const contentFields = allFields.filter(
    (f) => !isConfigField(f) && CONTENT_COMPONENTS.has(f.component),
  );

  const classFields = allFields.filter(
    (f) => f?.name === 'classes' || /^classes[_A-Z-]/.test(f?.name || ''),
  );

  const classOptions = classFields.flatMap((f) =>
    collectClassOptions(f.options),
  );

  const ownFilter = filters.find((f) => f?.id === templateFilterId)
    || filters.find((f) => f?.id === blockName);

  return {
    raw,
    definitions,
    models,
    filters,
    ownDefinition,
    definitionId: ownDefinition?.id ?? null,
    templateModelId: templateModelId ?? null,
    templateFilterId: templateFilterId ?? null,
    primaryModel,
    primaryModelId: primaryModel?.id ?? null,
    allFields,
    contentFields,
    fieldNames: allFields.map((f) => f?.name).filter(Boolean),
    contentFieldNames: contentFields.map((f) => f.name),
    /** authored cells (rows) after xwalk field collapse and _ grouping */
    cellNames: cellNames(contentFields),
    classOptions: [...new Set(classOptions)],
    hasClassesField: classFields.length > 0,
    /** child components this block accepts, if it is a container */
    allowedChildren: ownFilter?.components ?? null,
    /** every component id referenced by any filter in this file */
    referencedComponents: [
      ...new Set(filters.flatMap((f) => f?.components ?? [])),
    ],
    /** model ids declared in this file, for container/item resolution */
    declaredModelIds: models.map((m) => m?.id).filter(Boolean),
    declaredDefinitionIds: definitions.map((d) => d?.id).filter(Boolean),
    /** filter ids declared in this file — a filter's components[] may reference another filter id, not just a block */
    declaredFilterIds: filters.map((f) => f?.id).filter(Boolean),
  };
}
