// @ts-strict-ignore
import { ColumnPicker } from "@dashboard/components/Datagrid/ColumnPicker/ColumnPicker";
import { useColumns } from "@dashboard/components/Datagrid/ColumnPicker/useColumns";
import Datagrid from "@dashboard/components/Datagrid/Datagrid";
import {
  DatagridChangeStateContext,
  useDatagridChangeState,
} from "@dashboard/components/Datagrid/hooks/useDatagridChange";
import { useEmptyColumn } from "@dashboard/components/Datagrid/hooks/useEmptyColumn";
import { iconSize, iconStrokeWidthBySize } from "@dashboard/components/icons";
import { getProductStorefrontUrl } from "@dashboard/config";
import { type OrderLineFragment } from "@dashboard/graphql";
import useListSettings from "@dashboard/hooks/useListSettings";
import { productPath } from "@dashboard/products/urls";
import { ListViews } from "@dashboard/types";
import { type Theme } from "@glideapps/glide-data-grid";
import { ExternalLink, Globe } from "lucide-react";
import { useCallback, useMemo } from "react";
import { useIntl } from "react-intl";
import { Link } from "react-router-dom";

import { messages as orderMessages } from "../OrderListDatagrid/messages";
import { createGetCellContent, orderDetailsStaticColumnsAdapter } from "./datagrid";
import { messages } from "./messages";
import { OrderDetailsRowActions } from "./OrderDetailsRowActions";

interface OrderDetailsDatagridProps {
  lines: OrderLineFragment[];
  loading: boolean;
  onOrderLineShowMetadata: (id: string) => void;
  datagridCustomTheme?: Partial<Theme>;
}

export const OrderDetailsDatagrid = ({
  lines,
  loading,
  onOrderLineShowMetadata,
  datagridCustomTheme = {},
}: OrderDetailsDatagridProps) => {
  const intl = useIntl();

  const datagrid = useDatagridChangeState();
  const { updateListSettings, settings } = useListSettings(ListViews.ORDER_DETAILS_LIST);
  const emptyColumn = useEmptyColumn();
  const orderDetailsStaticColumns = useMemo(
    () => orderDetailsStaticColumnsAdapter(intl, emptyColumn),
    [intl, emptyColumn],
  );
  const handleColumnChange = useCallback(
    picked => {
      if (updateListSettings) {
        updateListSettings("columns", picked.filter(Boolean));
      }
    },
    [updateListSettings],
  );
  const { handlers, visibleColumns, staticColumns, selectedColumns, recentlyAddedColumn } =
    useColumns({
      gridName: "order_details_products",
      staticColumns: orderDetailsStaticColumns,
      selectedColumns: settings?.columns ?? [],
      onSave: handleColumnChange,
    });
  const getCellContent = useCallback(
    createGetCellContent({
      columns: visibleColumns,
      data: lines,
      loading,
      onOrderLineShowMetadata,
      intl,
    }),
    [visibleColumns, loading, lines, intl, onOrderLineShowMetadata],
  );
  const getMenuItems = useCallback(
    index => {
      const product = lines[index]?.variant?.product;
      const storefrontUrl = product?.slug ? getProductStorefrontUrl(product.slug) : undefined;

      return [
        {
          disabled: !product?.id,
          label: intl.formatMessage(messages.productDetails),
          Icon: product?.id ? (
            <Link to={productPath(product.id)} target="_blank">
              <ExternalLink size={iconSize.small} strokeWidth={iconStrokeWidthBySize.small} />
            </Link>
          ) : (
            <ExternalLink size={iconSize.small} strokeWidth={iconStrokeWidthBySize.small} />
          ),
          onSelect: () => false,
        },
        {
          disabled: !storefrontUrl,
          label: storefrontUrl
            ? `${intl.formatMessage(messages.openProductUrl)} (${storefrontUrl})`
            : intl.formatMessage(messages.openProductUrl),
          Icon: <Globe size={iconSize.small} strokeWidth={iconStrokeWidthBySize.small} />,
          onSelect: () => {
            if (storefrontUrl) {
              window.open(storefrontUrl, "_blank", "noopener,noreferrer");
            }
          },
        },
      ];
    },
    [intl, lines],
  );

  const renderRowActions = useCallback(
    index => (
      <OrderDetailsRowActions
        key={`row-actions-${index}`}
        menuItems={getMenuItems(index)}
        onShowMetadata={() => {
          if (lines[index]) {
            onOrderLineShowMetadata(lines[index].id);
          }
        }}
        disabled={loading}
        intl={intl}
      />
    ),
    [getMenuItems, lines, onOrderLineShowMetadata, loading, intl],
  );

  return (
    <DatagridChangeStateContext.Provider value={datagrid}>
      <Datagrid
        showEmptyDatagrid
        themeOverride={datagridCustomTheme}
        rowMarkers="none"
        columnSelect="single"
        freezeColumns={2}
        availableColumns={visibleColumns}
        verticalBorder={false}
        showTopBorder={false}
        emptyText={intl.formatMessage(orderMessages.emptyText)}
        getCellContent={getCellContent}
        getCellError={() => false}
        menuItems={getMenuItems}
        rows={loading ? 1 : lines.length}
        selectionActions={() => null}
        onColumnResize={handlers.onResize}
        onColumnMoved={handlers.onMove}
        recentlyAddedColumn={recentlyAddedColumn}
        renderColumnPicker={() => (
          <ColumnPicker
            staticColumns={staticColumns}
            selectedColumns={selectedColumns}
            onToggle={handlers.onToggle}
            align="end"
          />
        )}
        renderRowActions={renderRowActions}
        rowActionBarWidth={120}
      />
    </DatagridChangeStateContext.Provider>
  );
};
