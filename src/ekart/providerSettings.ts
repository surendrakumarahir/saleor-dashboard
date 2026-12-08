import { gql } from "@apollo/client";

export const SHIPPING_PROVIDER_SETTINGS_QUERY = gql`
  query ShippingProviderSettings {
    shippingProviderSettings {
      ekartEnabled
      daaklyEnabled
      ekartConfigured
      daaklyConfigured
      daaklyTestMode
    }
  }
`;

export const SHIPPING_PROVIDER_SETTINGS_UPDATE_MUTATION = gql`
  mutation ShippingProviderSettingsUpdate($ekartEnabled: Boolean, $daaklyEnabled: Boolean) {
    shippingProviderSettingsUpdate(ekartEnabled: $ekartEnabled, daaklyEnabled: $daaklyEnabled) {
      settings {
        ekartEnabled
        daaklyEnabled
        ekartConfigured
        daaklyConfigured
        daaklyTestMode
      }
      errors {
        field
        message
        code
      }
    }
  }
`;
