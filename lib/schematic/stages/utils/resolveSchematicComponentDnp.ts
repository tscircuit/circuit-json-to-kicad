import type { SchematicComponent } from "circuit-json"

type SchematicComponentWithDoNotPlace = SchematicComponent & {
  do_not_place?: boolean
}

export function resolveSchematicComponentDnp(params: {
  schematicComponent: SchematicComponentWithDoNotPlace
  unplacedSourceComponentIds?: ReadonlySet<string>
}): boolean {
  const { schematicComponent, unplacedSourceComponentIds } = params

  if (typeof schematicComponent.do_not_place === "boolean") {
    return schematicComponent.do_not_place
  }

  const sourceComponentId = schematicComponent.source_component_id
  if (
    sourceComponentId !== undefined &&
    unplacedSourceComponentIds?.has(sourceComponentId)
  ) {
    return true
  }

  return false
}
