// @ts-strict-ignore
import { useMutation, useQuery } from "@apollo/client";
import { DashboardCard } from "@dashboard/components/Card";
import {
  SHIPPING_PROVIDER_SETTINGS_QUERY,
  SHIPPING_PROVIDER_SETTINGS_UPDATE_MUTATION,
} from "@dashboard/ekart/providerSettings";
import { useNotifier } from "@dashboard/hooks/useNotifier";
import { Box, Skeleton, Text, Toggle } from "@saleor/macaw-ui-next";
import { Mail, Truck } from "lucide-react";

export const ShippingProviderSettingsCard = () => {
  const notify = useNotifier();
  const { data, loading, refetch } = useQuery(SHIPPING_PROVIDER_SETTINGS_QUERY, {
    fetchPolicy: "cache-and-network",
  });
  const [updateSettings, { loading: saving }] = useMutation(
    SHIPPING_PROVIDER_SETTINGS_UPDATE_MUTATION,
  );

  const settings = data?.shippingProviderSettings;
  const ekartEnabled = settings?.ekartEnabled ?? true;
  const daaklyEnabled = settings?.daaklyEnabled ?? true;

  const handleToggle = async (provider: "ekart" | "daakly", nextValue: boolean) => {
    try {
      const { data: resData } = await updateSettings({
        variables:
          provider === "ekart" ? { ekartEnabled: nextValue } : { daaklyEnabled: nextValue },
      });
      const res = resData?.shippingProviderSettingsUpdate;

      if (res?.errors?.length) {
        notify({
          status: "error",
          text: res.errors.map((e: any) => e.message).join(" "),
        });

        return;
      }

      await refetch();
      notify({
        status: "success",
        text: `${provider === "ekart" ? "Ekart" : "Daakly"} ${nextValue ? "enabled" : "disabled"}.`,
      });
    } catch (err: any) {
      notify({
        status: "error",
        text: err?.message || "Failed to update shipping provider settings.",
      });
    }
  };

  const providers = [
    {
      id: "ekart" as const,
      name: "Ekart Logistics",
      enabled: ekartEnabled,
      description: settings?.ekartConfigured
        ? "API credentials configured • Supports Prepaid & COD"
        : "API credentials not configured in backend .env",
      ariaLabel: "Toggle Ekart shipping",
      icon: <Truck size={20} />,
    },
    {
      id: "daakly" as const,
      name: "Daakly (India Post)",
      enabled: daaklyEnabled,
      description: settings?.daaklyConfigured
        ? `${settings?.daaklyTestMode ? "Sandbox mode (dk_test_…)" : "Live mode (dk_live_…)"} • Prepaid India Post`
        : "API key not configured in backend .env",
      ariaLabel: "Toggle Daakly shipping",
      icon: <Mail size={20} />,
    },
  ];

  return (
    <DashboardCard data-test-id="shipping-provider-settings-card">
      <DashboardCard.Header>
        <DashboardCard.Title>Shipping Providers (Ekart &amp; Daakly)</DashboardCard.Title>
      </DashboardCard.Header>
      <DashboardCard.Content>
        {loading && !settings ? (
          <Skeleton />
        ) : (
          <Box display="flex" flexDirection="column" gap={4}>
            <Text size={2} color="default2">
              Enable or disable courier parcel creation buttons on order pages. Existing booked
              shipments can still have labels printed or be cancelled even when disabled.
            </Text>

            {providers.map(provider => (
              <Box
                key={provider.id}
                padding={4}
                borderRadius={3}
                borderWidth={1}
                borderStyle="solid"
                borderColor="default1"
                display="flex"
                alignItems="center"
                justifyContent="space-between"
                gap={3}
              >
                <Box display="flex" alignItems="center" gap={3}>
                  {provider.icon}
                  <Box display="flex" flexDirection="column" gap={0.5}>
                    <Box display="flex" alignItems="center" gap={2}>
                      <Text size={3} fontWeight="bold">
                        {provider.name}
                      </Text>
                      <Text
                        size={1}
                        fontWeight="bold"
                        style={{
                          padding: "2px 8px",
                          borderRadius: 999,
                          backgroundColor: provider.enabled ? "#dcfce7" : "#fee2e2",
                          color: provider.enabled ? "#166534" : "#991b1b",
                        }}
                      >
                        {provider.enabled ? "Enabled" : "Disabled"}
                      </Text>
                    </Box>
                    <Text size={2} color="default2">
                      {provider.description}
                    </Text>
                  </Box>
                </Box>
                <Toggle
                  pressed={provider.enabled}
                  onPressedChange={pressed => handleToggle(provider.id, pressed)}
                  disabled={saving}
                  aria-label={provider.ariaLabel}
                />
              </Box>
            ))}
          </Box>
        )}
      </DashboardCard.Content>
    </DashboardCard>
  );
};
