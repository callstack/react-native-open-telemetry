const PACKAGE = 'react-native-open-telemetry';

function withOtel(config, {setupPath = require.resolve('react-native-open-telemetry/setup')} = {}) {
  const original = config.serializer?.getModulesRunBeforeMainModule;
  if (!original) {
    throw new Error(
      `${PACKAGE}/metro: apply withOtel to the merged config: withOtel(mergeConfig(getDefaultConfig(__dirname), config))`,
    );
  }
  return {
    ...config,
    serializer: {
      ...config.serializer,
      getModulesRunBeforeMainModule: entry => [...new Set([...original(entry), setupPath])],
    },
    transformer: {
      ...config.transformer,
      getTransformOptions: async (...args) => {
        const options = await config.transformer?.getTransformOptions?.(...args);
        const kept = options?.transform?.nonInlinedRequires ?? [];
        return {...options, transform: {...options?.transform, nonInlinedRequires: [...new Set([...kept, PACKAGE])]}};
      },
    },
  };
}

module.exports = {withOtel};
