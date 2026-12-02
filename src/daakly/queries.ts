import { gql } from "@apollo/client";

export const DAAKLY_DEFAULTS_QUERY = gql`
  query DaaklyDefaults {
    daaklyDefaults {
      configured
      testMode
      senderName
      senderPincode
      senderPhoneConfigured
      defaultWeightGrams
      defaultLengthCm
      defaultBreadthCm
      defaultHeightCm
    }
  }
`;

export const DAAKLY_PICKUP_ADDRESSES_QUERY = gql`
  query DaaklyPickupAddresses {
    daaklyPickupAddresses {
      id
      label
      name
      line1
      line2
      city
      state
      pincode
      phone
      isDefault
      defaultOfficeId
      defaultOfficeName
    }
  }
`;

export const DAAKLY_POST_OFFICES_QUERY = gql`
  query DaaklyPostOffices($pincode: String!) {
    daaklyPostOffices(pincode: $pincode) {
      id
      name
      pincode
      status
      officeType
      district
      state
    }
  }
`;

export const DAAKLY_WALLET_QUERY = gql`
  query DaaklyWallet {
    daaklyWallet {
      available
      balancePaise
      spendablePaise
      owedPaise
      note
    }
  }
`;

export const DAAKLY_QUOTES_QUERY = gql`
  query DaaklyQuotes(
    $orderId: ID!
    $weightGrams: Int!
    $lengthCm: Float!
    $breadthCm: Float!
    $heightCm: Float!
    $originPincode: String
    $service: DaaklyServiceEnum
  ) {
    daaklyQuotes(
      orderId: $orderId
      weightGrams: $weightGrams
      lengthCm: $lengthCm
      breadthCm: $breadthCm
      heightCm: $heightCm
      originPincode: $originPincode
      service: $service
    ) {
      originPincode
      destinationPincode
      serviceable
      zone
      zoneExplanation
      unserviceableReason
      unserviceableExplanation
      carrierMessage
      error
      quotes {
        quoteId
        service
        zone
        zoneExplanation
        weightG
        volumetricWeightG
        billableWeightG
        carrierCostPaise
        marginPaise
        marginTaxPaise
        totalPaise
        pricingSource
        isEstimate
        expiresAt
      }
    }
  }
`;

export const DAAKLY_CREATE_SHIPMENT_MUTATION = gql`
  mutation DaaklyCreateShipment($orderId: ID!, $input: DaaklyCreateShipmentInput!) {
    daaklyCreateShipment(orderId: $orderId, input: $input) {
      shipmentId
      consignment
      trackingUrl
      postagePaise
      order {
        id
        status
      }
      fulfillment {
        id
        status
        trackingNumber
      }
      errors {
        field
        message
        code
      }
    }
  }
`;

export const DAAKLY_DOWNLOAD_LABEL_MUTATION = gql`
  mutation DaaklyDownloadLabel($fulfillmentId: ID!, $regenerate: Boolean) {
    daaklyDownloadLabel(fulfillmentId: $fulfillmentId, regenerate: $regenerate) {
      label {
        shipmentId
        filename
        pdfBase64
      }
      errors {
        field
        message
        code
      }
    }
  }
`;

export const DAAKLY_CANCEL_SHIPMENT_MUTATION = gql`
  mutation DaaklyCancelShipment($fulfillmentId: ID!, $reason: String, $cancelFulfillment: Boolean) {
    daaklyCancelShipment(
      fulfillmentId: $fulfillmentId
      reason: $reason
      cancelFulfillment: $cancelFulfillment
    ) {
      shipmentId
      refundStatus
      order {
        id
        status
      }
      fulfillment {
        id
        status
        trackingNumber
      }
      errors {
        field
        message
        code
      }
    }
  }
`;
