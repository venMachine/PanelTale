import { DraftError } from "./draft";
import { checkOrderConfiguration, type OrderConfigurationInput } from "./order-configuration";

export function assertPaidCallPreconditions(order: OrderConfigurationInput & {
  characters: Array<{ name: string; description: string | null; photoKeys: string[] }>;
  consents: Array<{ kind: string }>;
}) {
  const configuration = checkOrderConfiguration(order);
  if (!configuration.ok) throw new DraftError(400, `invalid order configuration: ${configuration.reason}`);
  const hasValidHero = order.characters.some((hero) =>
    Boolean(hero.name.trim()) && (Boolean(hero.description?.trim()) || hero.photoKeys.some((key) => key.trim())),
  );
  if (!hasValidHero) {
    throw new DraftError(400, "valid hero with name and photo or description required");
  }
  if (!order.consents.some((consent) => consent.kind === "photo_processing")) {
    throw new DraftError(400, "photo_processing consent required");
  }
}
