import { observer } from 'mobx-react-lite';
import { Alert, Button, Input, Select, SelectItem, Autocomplete, AutocompleteItem, Tooltip, Chip } from '@heroui/react';
import { Icon } from '@/components/Common/Iconify/icons';
import { useTranslation } from 'react-i18next';
import { useState } from 'react';
import { RootStore } from '@/store';
import { AiSettingStore, AiModel, ModelCapabilities, ProviderModel } from '@/store/aiSettingStore';
import { DialogStore } from '@/store/module/Dialog';
import { ToastPlugin } from '@/store/module/Toast/Toast';
import { CAPABILITY_ICONS, CAPABILITY_LABELS, CAPABILITY_COLORS, DEFAULT_MODEL_TEMPLATES, runCheckedTestConnect } from './constants';
import { getFallbackTemplatesForProvider } from '@shared/lib/modelTemplates';
import { ProviderIcon, ModelIcon } from '@/components/BlinkoSettings/AiSetting/AIIcon';
import { api } from '@/lib/trpc';

// Utility function to format test connection results
const formatTestResults = (result: any, t: (key: string) => string): string => {
  const details: string[] = [];

  if (result?.capabilities?.inference?.success) {
    const response = result.capabilities.inference.response || '';
    details.push(`Chat: ✅ ${response}`);
  }

  if (result?.capabilities?.embedding?.success) {
    const dimensions = result.capabilities.embedding.dimensions || 0;
    details.push(`Embedding: ✅ ${dimensions} dimensions`);
  }

  if (result?.capabilities?.audio?.success) {
    const message = result.capabilities.audio.message || '';
    details.push(`Audio: ✅ ${message}`);
  }

  return `${t('check-connect-success')} - ${details.join(', ')}`;
};

interface ModelDialogContentProps {
  model?: AiModel;
}

export default observer(function ModelDialogContent({ model }: ModelDialogContentProps) {
  const { t } = useTranslation()
  const aiSettingStore = RootStore.Get(AiSettingStore);
  const [errors, setErrors] = useState<{ [key: string]: string }>({});
  const [fetchError, setFetchError] = useState<string | null>(null);

  const [editingModel, setEditingModel] = useState<Partial<AiModel>>(() => {
    if (model) {
      return { ...model };
    }
    return {
      id: 0,
      providerId: aiSettingStore.aiProviders.value?.[0]?.id || 0,
      title: '',
      modelKey: '',
      capabilities: {
        inference: true,
        tools: false,
        image: false,
        imageGeneration: false,
        video: false,
        audio: false,
        embedding: false,
        rerank: false
      },
      config: {
        embeddingDimensions: 0
      },
      sortOrder: 0
    };
  });

  const selectedProvider = aiSettingStore.aiProviders.value?.find(p => p.id === editingModel.providerId);

  const getProviderModels = (): ProviderModel[] => {
    if (!selectedProvider) return [];
    return aiSettingStore.getProviderModels(selectedProvider.id);
  };

  const fetchProviderModels = async () => {
    if (!selectedProvider) return;
    setFetchError(null);
    try {
      const list = await aiSettingStore.fetchProviderModels.call(selectedProvider as any);
      if (!Array.isArray(list) || list.length === 0) {
        setFetchError('服务商返回了空模型列表，请检查 Base URL 与 API Key，或直接从下方内置推荐模型中选择 / 手动输入模型 ID。');
      }
    } catch (error: any) {
      console.error('Failed to fetch provider models:', error);
      setFetchError(error?.message || '获取模型列表失败，可直接从下方内置推荐模型选择或手动输入模型 ID。');
    }
  };

  const handleModelSelect = (modelKey: string) => {
    const providerModels = getProviderModels();
    const providerModel = providerModels.find(m => m.id === modelKey);
    const exactTemplate = DEFAULT_MODEL_TEMPLATES.find(
      t => t.modelKey.toLowerCase() === modelKey.toLowerCase(),
    );
    const defaultTemplate =
      exactTemplate ||
      DEFAULT_MODEL_TEMPLATES.find(t => modelKey.toLowerCase().includes(t.modelKey.toLowerCase()));

    if (providerModel) {
      const capabilities = defaultTemplate?.capabilities || aiSettingStore.inferModelCapabilities(modelKey);
      const config = defaultTemplate?.config || {};

      setEditingModel(prev => ({
        ...prev,
        modelKey: providerModel.id,
        title: prev.title?.trim() ? prev.title : providerModel.name,
        capabilities: capabilities as ModelCapabilities,
        config: {
          ...prev.config,
          ...config
        }
      }));
    } else {
      const capabilities = defaultTemplate?.capabilities || aiSettingStore.inferModelCapabilities(modelKey);
      const title = exactTemplate?.title || defaultTemplate?.title || modelKey;
      const config = defaultTemplate?.config || {};

      setEditingModel(prev => ({
        ...prev,
        modelKey,
        title: prev.title?.trim() ? prev.title : title,
        capabilities: capabilities as ModelCapabilities,
        config: {
          ...prev.config,
          ...config
        }
      }));
    }
  };

  const getAllAvailableModels = () => {
    const providerModels = getProviderModels();
    const seen = new Set<string>();
    const combined: Array<{ id: string; name: string; source: 'provider' | 'builtin' }> = [];

    for (const m of providerModels) {
      if (!m?.id || seen.has(m.id)) continue;
      seen.add(m.id);
      combined.push({ id: m.id, name: m.name || m.id, source: 'provider' });
    }

    if (selectedProvider) {
      for (const tpl of getFallbackTemplatesForProvider(selectedProvider.provider)) {
        if (seen.has(tpl.modelKey)) continue;
        seen.add(tpl.modelKey);
        combined.push({ id: tpl.modelKey, name: tpl.title, source: 'builtin' });
      }
    }

    return combined;
  };

  const validateForm = (): boolean => {
    const newErrors: { [key: string]: string } = {};

    if (!editingModel.providerId) {
      newErrors.providerId = '请选择服务商';
    }

    if (!editingModel.title?.trim()) {
      newErrors.title = '请输入模型显示名称';
    }

    const trimmedKey = editingModel.modelKey?.trim() || '';
    if (!trimmedKey) {
      newErrors.modelKey = '请从列表选择或输入接口真实模型 ID';
    } else if (/\s/.test(trimmedKey)) {
      newErrors.modelKey = '模型 ID 不能包含空格（如 gemini-4-neon、gemini-4-carbon），请不要填入带空格的显示名称';
    } else if (
      selectedProvider &&
      ['google', 'gemini'].includes(selectedProvider.provider.toLowerCase()) &&
      /^gemini-[a-z0-9.-]+$/i.test(trimmedKey) &&
      trimmedKey !== trimmedKey.toLowerCase()
    ) {
      newErrors.modelKey = `Google 模型 ID 需全部小写，请改为 ${trimmedKey.toLowerCase()}`;
    }


    const hasCapabilities = editingModel.capabilities &&
      Object.values(editingModel.capabilities).some(cap => cap === true);
    if (!hasCapabilities) {
      newErrors.capabilities = 'Please select at least one capability';
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const testModelConnection = async () => {
    if (!editingModel.modelKey || !selectedProvider || !editingModel.capabilities) return;

    try {
      RootStore.Get(ToastPlugin).promise(
        runCheckedTestConnect({
          providerId: selectedProvider.id,
          modelKey: editingModel.modelKey,
          capabilities: editingModel.capabilities
        }),
        {
          loading: t('loading'),
          success: (result: any) => {
            console.log(result);
            return formatTestResults(result, t);
          },
          error: (error: any) => {
            return `${t('check-connect-error')}: ${error.message}`;
          },
        }
      );
    } catch (error) {
      console.error('Test connection failed:', error);
    }
  };

  const handleSaveModel = async () => {
    if (!editingModel) return;

    if (!validateForm()) {
      return;
    }

    if (editingModel.id) {
      await aiSettingStore.updateModel.call(editingModel as any);
    } else {
      await aiSettingStore.createModel.call(editingModel as any);
    }
    RootStore.Get(DialogStore).close();

  };

  return (
    <div className="space-y-6">
      <Select
        label="Provider"
        placeholder="Select provider"
        selectedKeys={editingModel.providerId ? [String(editingModel.providerId)] : []}
        onSelectionChange={(keys) => {
          const value = Array.from(keys)[0];
          setEditingModel(prev => ({ ...prev, providerId: Number(value) }));
          // Clear error message
          if (errors.providerId) {
            setErrors(prev => ({ ...prev, providerId: '' }));
          }
        }}
        classNames={{
          base: "bg-secondbackground",
          trigger: "bg-secondbackground"
        }}
        isInvalid={!!errors.providerId}
        errorMessage={errors.providerId}
      >
        {(aiSettingStore.aiProviders.value || []).map(provider => (
          <SelectItem
            key={provider.id}
            startContent={<ProviderIcon provider={provider.provider} className="w-4 h-4" />}
          >
            {provider.title}
          </SelectItem>
        ))}
      </Select>

      <Input
        label={t('model-name')}
        placeholder="输入自定义显示名称（如：Google主力模型）"
        description="仅用于界面显示，不影响接口调用"
        value={editingModel.title || ''}
        onValueChange={(value) => {
          setEditingModel(prev => ({ ...prev, title: value }));
          // Clear error message
          if (errors.title) {
            setErrors(prev => ({ ...prev, title: '' }));
          }
        }}
        classNames={{
          base: "bg-secondbackground",
          inputWrapper: "bg-secondbackground"
        }}
        isInvalid={!!errors.title}
        errorMessage={errors.title}
      />

      <div className="space-y-3">
        <div className="flex justify-between items-center">
          <p className="text-sm font-semibold text-default-600">{t('model-selection')}</p>
          <Button
            size="sm"
            variant="light"
            color="primary"
            data-ai-fetch-models-btn="true"
            startContent={
              aiSettingStore.fetchProviderModels.loading.value ? (
                <Icon icon="line-md:loading-twotone-loop" width="14" height="14" className="animate-spin" />
              ) : (
                <Icon icon="famicons:sync" width="14" height="14" />
              )
            }
            onPress={fetchProviderModels}
            isDisabled={!selectedProvider}
          >
            {t('refresh-model-list')}
          </Button>
        </div>
        {fetchError && (
          <Alert
            color="warning"
            variant="faded"
            data-ai-fetch-models-error="true"
            title={fetchError}
            className="text-xs py-2"
          />
        )}
        <Autocomplete
          label="模型 ID（modelKey）"
          placeholder="点击下拉选择模型，或直接手动输入模型 ID（如 gemini-4-neon / gemini-4-carbon）"
          description="必须填服务商 API 实际识别的模型 ID（区分大小写且不能含空格）；远程拉取失败时也可直接选内置推荐或快捷填入"
          inputValue={editingModel.modelKey || ''}
          onInputChange={(value) => {
            const exactTemplate = DEFAULT_MODEL_TEMPLATES.find(
              t => t.modelKey.toLowerCase() === value.trim().toLowerCase(),
            );
            setEditingModel(prev => ({
              ...prev,
              modelKey: value,
              ...(exactTemplate && !prev.id
                ? {
                    capabilities: {
                      inference: exactTemplate.capabilities.inference || false,
                      tools: exactTemplate.capabilities.tools || false,
                      image: exactTemplate.capabilities.image || false,
                      imageGeneration: exactTemplate.capabilities.imageGeneration || false,
                      video: exactTemplate.capabilities.video || false,
                      audio: exactTemplate.capabilities.audio || false,
                      embedding: exactTemplate.capabilities.embedding || false,
                      rerank: exactTemplate.capabilities.rerank || false,
                    },
                    config: { ...prev.config, ...(exactTemplate.config || {}) },
                  }
                : {}),
            }));

            // Clear error message
            if (errors.modelKey) {
              setErrors(prev => ({ ...prev, modelKey: '' }));
            }
          }}
          onSelectionChange={(key) => {
            if (key) {
              handleModelSelect(String(key));
              if (errors.modelKey) {
                setErrors(prev => ({ ...prev, modelKey: '' }));
              }
            }
          }}
          allowsCustomValue
          menuTrigger="focus"
          defaultItems={getAllAvailableModels()}
          classNames={{
            base: "bg-secondbackground",
            popoverContent: "bg-secondbackground",
            listboxWrapper: "bg-secondbackground"
          }}
          isInvalid={!!errors.modelKey}
          errorMessage={errors.modelKey}
        >
          {(model) => (
            <AutocompleteItem
              key={model.id}
              textValue={model.id}
              startContent={
                <ModelIcon modelName={model.id} className="w-4 h-4" />
              }
              description={model.source === 'builtin' ? `${model.name} · 内置推荐` : model.name}
            >
              {model.id}
            </AutocompleteItem>
          )}
        </Autocomplete>
        {getAllAvailableModels().length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            <span className="text-[11px] text-default-400">快捷填入：</span>
            {getAllAvailableModels().slice(0, 8).map((m) => (
              <button
                key={m.id}
                type="button"
                data-ai-quick-model={m.id}
                onClick={() => {
                  handleModelSelect(m.id);
                  if (errors.modelKey) setErrors((prev) => ({ ...prev, modelKey: '' }));
                }}
                className={`px-2 py-0.5 rounded-full border text-[11px] transition-colors cursor-pointer ${
                  editingModel.modelKey === m.id
                    ? 'border-primary bg-primary/10 text-primary font-medium'
                    : 'border-default-200 bg-default-50 hover:border-primary/60 text-default-600'
                }`}
              >
                {m.id}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="space-y-3">
        <div>
          <p className="text-sm font-semibold text-default-600">{t('model-capabilities')}</p>
          <p className="text-xs text-default-500 mt-1 flex items-center">
            <Icon icon="hugeicons:alert-circle" width="12" height="12" className="inline mr-1 text-warning" />
            <div>{t('model-cap-desc')}</div>
          </p>
        </div>
        <div className="flex flex-wrap gap-2 p-4 bg-default-50 rounded-lg">
          {Object.entries(CAPABILITY_LABELS).map(([key, label]) => {
            const isSelected = editingModel.capabilities?.[key as keyof ModelCapabilities] || false;
            return (
              <Chip
                key={key}
                size="sm"
                startContent={CAPABILITY_ICONS[key as keyof ModelCapabilities]}
                variant={isSelected ? "solid" : "bordered"}
                color={isSelected ? CAPABILITY_COLORS[key as keyof ModelCapabilities] : "default"}
                className={`cursor-pointer transition-all hover:scale-105 ${isSelected ? 'text-white' : 'hover:border-primary'
                  }`}
                onClick={() => {
                  setEditingModel(prev => ({
                    ...prev,
                    capabilities: {
                      ...prev.capabilities,
                      [key]: !isSelected
                    }
                  }));
                  // Clear error message
                  if (errors.capabilities) {
                    setErrors(prev => ({ ...prev, capabilities: '' }));
                  }
                }}
              >
                {label}
              </Chip>
            );
          })}
        </div>
        {errors.capabilities && (
          <p className="text-sm text-danger">{errors.capabilities}</p>
        )}

        {/* Audio capability warning */}
        {editingModel.capabilities?.audio && (
          <div className="mt-2 p-3 bg-warning-50 border border-warning-200 rounded-lg">
            <p className="text-sm text-warning-700">
              <Icon icon="hugeicons:alert-circle" width="14" height="14" className="inline mr-2" />
              Currently only OpenAI-compatible audio models are supported.
            </p>
          </div>
        )}
      </div>

      {/* Embedding Dimensions - Only show for embedding models */}
      {editingModel.capabilities?.embedding && (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <Icon icon="hugeicons:search-list-02" width="16" height="16" />
            <p className="text-sm font-semibold text-default-600">Embedding Dimensions</p>
            <Tooltip content="Specify the dimensions for this embedding model. Leave 0 for auto-detection.">
              <Icon icon="proicons:info" width="14" height="14" />
            </Tooltip>
          </div>
          <Input
            type="number"
            label="Dimensions"
            placeholder="0 (auto-detect)"
            value={String(editingModel.config?.embeddingDimensions || 0)}
            onChange={(e) => {
              const dimensions = parseInt(e.target.value) || 0;
              setEditingModel(prev => ({
                ...prev,
                config: {
                  ...prev.config,
                  embeddingDimensions: dimensions
                }
              }));
            }}
            description="Common values: 384, 512, 768, 1024, 1536, 3072. Set to 0 for auto-detection."
            classNames={{
              base: "bg-secondbackground",
              inputWrapper: "bg-secondbackground"
            }}
          />
        </div>
      )}

      <div className="flex justify-between gap-2 pt-6 border-t border-default-200">
        <Button
          color="primary"
          variant='light'
          startContent={<Icon icon="hugeicons:connect" width="16" height="16" />}
          onPress={testModelConnection}
          isDisabled={!editingModel.modelKey || !selectedProvider}
        >
          {t('test-connection')}
        </Button>
        <div className="flex gap-2">
          <Button variant="flat" onPress={() => RootStore.Get(DialogStore).close()}>
            Cancel
          </Button>
          <Button color="primary" onPress={handleSaveModel}>
            {editingModel.id ? t('update') : t('create')}
          </Button>
        </div>
      </div>
    </div>
  );
});