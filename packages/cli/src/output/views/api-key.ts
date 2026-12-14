import {
  ApiKey,
  ApiKeyCompact,
  type CreatedApiKey,
  CreatedApiKeyCompact,
} from "@metabase/client/domain/api-key";
import { z } from "zod";

import type { ResourceView } from "../view";

export const apiKeyView: ResourceView<ApiKey> = {
  compactPick: ApiKeyCompact,
  tableColumns: [
    { key: "id", label: "ID" },
    { key: "name", label: "Name" },
    { key: "masked_key", label: "Key" },
    { key: "scope", label: "Scope" },
  ],
};

export const createdApiKeyView: ResourceView<CreatedApiKey> = {
  compactPick: CreatedApiKeyCompact,
  tableColumns: [
    { key: "id", label: "ID" },
    { key: "name", label: "Name" },
    { key: "unmasked_key", label: "Key" },
  ],
};

export const StoredApiKey = ApiKey.extend({ profile: z.string(), url: z.string() });
type StoredApiKey = z.infer<typeof StoredApiKey>;

const StoredApiKeyCompact = StoredApiKey.pick({
  id: true,
  name: true,
  masked_key: true,
  profile: true,
  url: true,
}).strip();

export const storedApiKeyView: ResourceView<StoredApiKey> = {
  compactPick: StoredApiKeyCompact,
  tableColumns: [
    { key: "id", label: "ID" },
    { key: "name", label: "Name" },
    { key: "masked_key", label: "Key" },
    { key: "profile", label: "Profile" },
    { key: "url", label: "Metabase URL" },
  ],
};
