import { AppBlock, kv, lifecycle, events } from "@slflows/sdk/v1";

type ValidType = "variable" | "secret";

export function createUseBlock(type: ValidType): AppBlock {
  // Runtime validation
  if (type !== "variable" && type !== "secret") {
    throw new Error(`Invalid type: ${type}. Must be 'variable' or 'secret'`);
  }

  const sensitive = type === "secret";

  return {
    name: `Use project ${type}`,
    description: `Use a project-level ${sensitive ? "secret" : "plaintext variable"}`,
    category: sensitive ? "Secrets" : "Variables",

    config: {
      name: {
        name: `${sensitive ? "Secret" : "Variable"} name`,
        description: `Name of the ${sensitive ? "secret" : "plaintext variable"} to retrieve`,
        type: "string",
        required: true,
        fixed: true, // Fixed name to ensure it's always provided
        suggestValues: async ({ searchPhrase }) => {
          const prefix = `${type}::`;
          const names: string[] = [];
          let startingKey: string | undefined;

          do {
            const result = await kv.app.list({
              keyPrefix: prefix,
              startingKey,
            });

            for (const pair of result.pairs) {
              if (pair.value != null) {
                names.push(pair.key.slice(prefix.length));
              }
            }

            startingKey = result.nextStartingKey;
          } while (startingKey);

          const needle = searchPhrase?.toLowerCase();

          const filtered = needle
            ? names.filter((name) => name.toLowerCase().includes(needle))
            : names;

          return {
            suggestedValues: filtered.map((name) => ({
              label: name,
              value: name,
            })),
          };
        },
      },
    },

    signals: {
      value: {
        name: "Value",
        description: `Current value of the ${sensitive ? "secret" : "plaintext variable"}`,
        sensitive,
      },
    },

    outputs: {
      default: {
        name: "Value changed",
        description: `Emitted when the ${sensitive ? "secret" : "plaintext variable"} value changes`,
        type: {
          type: "object",
          properties: {
            name: { type: "string" },
            previousValue: { type: "string" },
            newValue: { type: "string" },
          },
        },
      },
    },

    onInternalMessage: async () => {
      await lifecycle.sync();
    },

    onSync: async ({ block }) => {
      const { value } = await kv.app.get(`${type}::${block.config.name}`);

      if (value === undefined) {
        return {
          signalUpdates: { value: null },
          newStatus: "failed",
          customStatusDescription: "Not found",
        };
      }

      // Check if value has changed from previous signal
      const previousValue = block.lifecycle?.signals?.value;
      const hasChanged = previousValue !== value;

      // Emit event if value changed
      if (hasChanged) {
        await events.emit({
          name: block.config.name,
          previousValue,
          newValue: value,
        });
      }

      return {
        signalUpdates: { value },
        newStatus: "ready",
      };
    },
  };
}
