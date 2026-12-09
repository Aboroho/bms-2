export type AttributeSelection = { attributeId: string; valueIds: string[] };

export function generateAttributeCombinations(attributes: AttributeSelection[], limit = 500): string[][] {
  if (attributes.length > 8) throw new RangeError('At most eight attributes may be selected.');
  const seenAttributes = new Set<string>();
  let combinations: string[][] = [[]];
  for (const attribute of attributes) {
    if (seenAttributes.has(attribute.attributeId)) throw new Error('An attribute may be selected only once.');
    seenAttributes.add(attribute.attributeId);
    if (attribute.valueIds.length === 0) throw new Error('Each selected attribute must have at least one value.');
    if (new Set(attribute.valueIds).size !== attribute.valueIds.length) throw new Error('Duplicate values are not allowed.');
    if (combinations.length * attribute.valueIds.length > limit) throw new RangeError(`A product may have no more than ${limit} variants.`);
    combinations = combinations.flatMap((combination) => attribute.valueIds.map((valueId) => [...combination, valueId]));
  }
  return combinations;
}

export function attributeCombinationKey(valueIds: string[]): string {
  return valueIds.join('|');
}

export function makeVariantSku(baseSku: string, valueCodes: string[]): string {
  const suffix = valueCodes.map((code) => code.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '')).filter(Boolean).join('-');
  const base = baseSku.trim().toUpperCase().replace(/[^A-Z0-9-]+/g, '-').replace(/^-|-$/g, '');
  return suffix ? `${base}-${suffix}`.slice(0, 100) : base.slice(0, 100);
}
