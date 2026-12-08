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
          paymentStatus
          status
          chargeStatus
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
          billingAddress {
            firstName
            lastName
            phone
          }
          privateMetadata {
            key
            value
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
