import useLocalize from '~/hooks/useLocalize';

export default function CapabilityHub() {
  const localize = useLocalize();

  return (
    <main className="bg-surface-canvas h-full p-6">
      <h1 className="text-text-primary text-lg font-semibold">
        {localize('com_ui_capability_hub')}
      </h1>
    </main>
  );
}
