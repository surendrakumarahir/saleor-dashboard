import { gql } from "@apollo/client";

export const statusHubOrdersQuery = gql`
  query StatusHubOrders(
    $first: Int
    $after: String
    $last: Int
    $before: String
    $where: OrderWhereInput
    $search: String
  ) {
    orders(
      before: $before
      after: $after
      first: $first
      last: $last
      where: $where
      search: $search
    ) {
      edges {
        node {
          id
          created
          number
          isPaid
          paymentStatus
          status
          chargeStatus
          authorizeStatus
          shippingMethodName
          userEmail
          channel {
            id
            name
          }
          total {
            gross {
              amount
              currency
            }
          }
          totalAuthorized {
            amount
            currency
          }
          totalCharged {
            amount
            currency
          }
          billingAddress {
            firstName
            lastName
            phone
          }
          privateMetadata {
            key
            value
          }
          transactions {
            id
            name
            chargedAmount {
              amount
            }
            authorizedAmount {
              amount
            }
            paymentMethodDetails {
              ... on OtherPaymentMethodDetails {
                name
              }
              ... on CardPaymentMethodDetails {
                name
              }
            }
          }
          fulfillments {
            id
            status
            trackingNumber
          }
        }
      }
      pageInfo {
        hasPreviousPage
        hasNextPage
        startCursor
        endCursor
      }
    }
  }
`;

export const statusHubPersonalTodosQuery = gql`
  query StatusHubPersonalTodos {
    me {
      id
      privateMetadata {
        key
        value
      }
    }
  }
`;
