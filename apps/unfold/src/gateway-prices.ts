type GatewayModel = { model_name?: unknown; litellm_params?: { complexity_router_config?: { tiers?: unknown } }; model_info?: Record<string, unknown> };

/** The aliases an auto-router sends requests to. The router has no price of its own: LiteLLM charges the model that answers. */
function tiersOf(model: GatewayModel): string[] | undefined {
  const tiers = model.litellm_params?.complexity_router_config?.tiers;
  return tiers && typeof tiers === 'object' ? Object.values(tiers).filter((tier): tier is string => typeof tier === 'string') : undefined;
}

const hasPrice = ({ model_info: info }: GatewayModel) => Object.entries(info ?? {}).some(([name, value]) => name.includes('cost') && typeof value === 'number') || Array.isArray(info?.tiered_pricing);

/**
 * The models behind `alias` that LiteLLM's `/model/info` states no price for. LiteLLM counts what they do as zero, so no
 * budget in dollars stops an agent on them. A price of 0 is a price: it says that the model is free. An alias the gateway
 * does not list is not judged.
 */
export function modelsWithoutPrice(listed: GatewayModel[], alias: string, seen = new Set<string>()): string[] {
  if (seen.has(alias)) return [];
  seen.add(alias);
  const deployments = listed.filter(model => model.model_name === alias);
  const tiers = deployments.flatMap(model => tiersOf(model) ?? []);
  const unpriced = deployments.some(model => !tiersOf(model) && !hasPrice(model)) ? [alias] : [];
  return [...unpriced, ...tiers.flatMap(tier => modelsWithoutPrice(listed, tier, seen))];
}
