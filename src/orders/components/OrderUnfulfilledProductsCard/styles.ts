import { makeStyles } from "@saleor/macaw-ui";

export const useStyles = makeStyles(
  theme => ({
    table: {
      "& td, & th": {
        "&:not(:first-child):not(:last-child)": {
          paddingLeft: theme.spacing(1),
          paddingRight: theme.spacing(1),
        },
      },
      tableLayout: "fixed",
    },
    toolbarButton: {
      border: 0,
    },
    toolbarButtonContent: {
      display: "flex",
      justifyContent: "center",
      alignItems: "center",
      cursor: "pointer",
    },
    cardTitle: {
      justifyContent: "space-between",
      flexWrap: "wrap",
      gap: theme.spacing(1.5),
      "& > div": {
        "&:first-child": {
          flex: "0 0 auto",
          whiteSpace: "nowrap",
        },
        "&:last-child": {
          flex: "0 1 auto",
          minWidth: 0,
          marginLeft: theme.spacing(1),
        },
      },
      "& button": {
        whiteSpace: "nowrap",
      },
      [theme.breakpoints.down("sm")]: {
        flexDirection: "column",
        alignItems: "flex-start",
        paddingLeft: theme.spacing(2),
        paddingRight: theme.spacing(2),
        "& > div": {
          "&:last-child": {
            marginLeft: 0,
            width: "100%",
          },
        },
        "& button": {
          flex: "1 1 auto",
          justifyContent: "center",
        },
      },
    },
  }),
  { name: "OrderUnfulfilledItems" },
);
