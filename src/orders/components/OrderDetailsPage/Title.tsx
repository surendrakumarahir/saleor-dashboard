import { DateTime } from "@dashboard/components/Date/DateTime";
import { Pill } from "@dashboard/components/Pill";
import { type OrderDetailsFragment } from "@dashboard/graphql";
import { transformOrderStatus } from "@dashboard/misc";
import { makeStyles } from "@saleor/macaw-ui";
import { Box, Skeleton, Text } from "@saleor/macaw-ui-next";
import { useIntl } from "react-intl";

interface TitleProps {
  order?: OrderDetailsFragment;
}

const useStyles = makeStyles(
  theme => ({
    container: {
      alignItems: "center",
      display: "flex",
      gap: theme.spacing(2),
      minWidth: 0,
    },
    titleRow: {
      display: "flex",
      alignItems: "center",
      flexWrap: "nowrap",
      minWidth: 0,
      whiteSpace: "nowrap",
    },
    statusContainer: {
      marginLeft: theme.spacing(1.5),
      flexShrink: 0,
    },
    dateContainer: {
      whiteSpace: "nowrap",
      [theme.breakpoints.down("sm")]: {
        display: "none",
      },
    },
  }),
  { name: "OrderDetailsTitle" },
);
const Title = (props: TitleProps) => {
  const intl = useIntl();
  const classes = useStyles(props);
  const { order } = props;

  if (!order) {
    return (
      <div className={classes.container}>
        <Skeleton __width="8em" />
        <Skeleton __width="10em" />
      </div>
    );
  }

  const { localized, status } = transformOrderStatus(order.status, intl);

  return (
    <div className={classes.container}>
      <Box className={classes.titleRow}>
        {intl.formatMessage(
          { id: "AqXzM2", defaultMessage: "Order #{orderNumber}" },
          { orderNumber: order?.number },
        )}
        <div className={classes.statusContainer}>
          <Pill data-test-id="status-info" label={localized} color={status} />
        </div>
      </Box>

      <div className={classes.dateContainer}>
        {order && order.created ? (
          <Text size={3} fontWeight="regular">
            <DateTime date={order.created} plain />
          </Text>
        ) : (
          <Skeleton __width="10em" />
        )}
      </div>
    </div>
  );
};

export default Title;
