import { DashboardCard } from "@dashboard/components/Card";
import { type OrderDetailsFragment } from "@dashboard/graphql";
import { type SubmitPromise } from "@dashboard/hooks/useForm";
import { useNotifier } from "@dashboard/hooks/useNotifier";
import { type FormData as HistoryFormData } from "@dashboard/orders/components/OrderHistory";
import { Box, Button, Checkbox, Input, Text, Textarea } from "@saleor/macaw-ui-next";
import { Mail, MessageCircle, Phone, Send } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { FormattedMessage, useIntl } from "react-intl";

import styles from "./OrderWhatsAppAlert.module.css";
import {
  getCustomerEmailFromOrder,
  getCustomerNameFromOrder,
  getCustomerPhoneFromOrder,
  getFormattedOrderTotal,
  openOrderEmail,
  openOrderWhatsApp,
  WHATSAPP_ALERT_TEMPLATES,
} from "./whatsAppTemplates";

type AlertChannel = "whatsapp" | "email";

interface OrderWhatsAppAlertProps {
  order?: OrderDetailsFragment | null;
  onLogNote?: (data: HistoryFormData) => SubmitPromise;
}

export const OrderWhatsAppAlert = ({ order, onLogNote }: OrderWhatsAppAlertProps) => {
  const intl = useIntl();
  const notify = useNotifier();

  const defaultPhone = getCustomerPhoneFromOrder(order);
  const defaultEmail = getCustomerEmailFromOrder(order);
  const customerName = getCustomerNameFromOrder(order);
  const orderNumber = order?.number ?? "";
  const total = getFormattedOrderTotal(order);

  const context = useMemo(
    () => ({
      customerName,
      orderNumber,
      total,
    }),
    [customerName, orderNumber, total],
  );

  const [channel, setChannel] = useState<AlertChannel>("whatsapp");
  const [phone, setPhone] = useState(defaultPhone);
  const [email, setEmail] = useState(defaultEmail);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(
    WHATSAPP_ALERT_TEMPLATES[0].id,
  );
  const [emailSubject, setEmailSubject] = useState(() =>
    WHATSAPP_ALERT_TEMPLATES[0].buildSubject(context),
  );
  const [message, setMessage] = useState(() =>
    WHATSAPP_ALERT_TEMPLATES[0].buildMessage(context),
  );
  const [logToHistory, setLogToHistory] = useState(true);

  useEffect(() => {
    setPhone(defaultPhone);
  }, [defaultPhone]);

  useEffect(() => {
    setEmail(defaultEmail);
  }, [defaultEmail]);

  useEffect(() => {
    const activeTemplate = WHATSAPP_ALERT_TEMPLATES.find(t => t.id === selectedTemplateId);

    if (activeTemplate) {
      setEmailSubject(activeTemplate.buildSubject(context));
      setMessage(activeTemplate.buildMessage(context));
    }
  }, [context, selectedTemplateId]);

  const handleTemplateSelect = (templateId: string) => {
    setSelectedTemplateId(templateId);

    const template = WHATSAPP_ALERT_TEMPLATES.find(t => t.id === templateId);

    if (template) {
      setEmailSubject(template.buildSubject(context));
      setMessage(template.buildMessage(context));
    }
  };

  const handleSendWhatsApp = () => {
    const trimmedMessage = message.trim();

    if (!trimmedMessage) {
      notify({
        status: "error",
        text: intl.formatMessage({
          id: 'GNbti+',
          defaultMessage: "Please enter a message before sending on WhatsApp.",
        }),
      });

      return;
    }

    const opened = openOrderWhatsApp(phone, trimmedMessage);

    if (!opened) {
      notify({
        status: "error",
        text: intl.formatMessage({
          id: '22u/T2',
          defaultMessage: "Please enter a valid customer phone number.",
        }),
      });

      return;
    }

    if (logToHistory && onLogNote) {
      onLogNote({
        message: `[WhatsApp Alert to ${phone}] ${trimmedMessage}`,
      });
    }

    notify({
      status: "success",
      text: intl.formatMessage(
        {
          id: 'dHB2DN',
          defaultMessage: "Opening WhatsApp chat for {name}",
        },
        { name: customerName },
      ),
    });
  };

  const handleSendEmail = () => {
    const trimmedMessage = message.trim();
    const trimmedSubject =
      emailSubject.trim() || `Update regarding your EasyToPick Order #${orderNumber}`;

    if (!trimmedMessage) {
      notify({
        status: "error",
        text: intl.formatMessage({
          id: 'YmKr3I',
          defaultMessage: "Please enter a message before sending email.",
        }),
      });

      return;
    }

    const opened = openOrderEmail(email, trimmedSubject, trimmedMessage);

    if (!opened) {
      notify({
        status: "error",
        text: intl.formatMessage({
          id: 'FIzbMs',
          defaultMessage: "Please enter a valid customer email address.",
        }),
      });

      return;
    }

    if (logToHistory && onLogNote) {
      onLogNote({
        message: `[Email Alert to ${email}] Subject: ${trimmedSubject} — ${trimmedMessage}`,
      });
    }

    notify({
      status: "success",
      text: intl.formatMessage(
        {
          id: 'lr68n3',
          defaultMessage: "Opening email composer for {name}",
        },
        { name: customerName },
      ),
    });
  };

  const canSendWhatsApp = Boolean(phone.trim() && message.trim());
  const canSendEmail = Boolean(email.trim() && email.includes("@") && message.trim());

  return (
    <DashboardCard data-test-id="order-whatsapp-alert" className={styles.card}>
      <DashboardCard.Header>
        <DashboardCard.Title>
          <Box display="flex" alignItems="center" gap={2}>
            <Box
              display="flex"
              alignItems="center"
              justifyContent="center"
              padding={1}
              borderRadius={3}
              style={{
                backgroundColor: channel === "whatsapp" ? "#dcfce7" : "#dbeafe",
                color: channel === "whatsapp" ? "#15803d" : "#1d4ed8",
              }}
            >
              {channel === "whatsapp" ? <MessageCircle size={16} /> : <Mail size={16} />}
            </Box>
            <FormattedMessage
              id="b5H8+j"
              defaultMessage="Customer Alert (WhatsApp & Email)"
            />
          </Box>
        </DashboardCard.Title>
      </DashboardCard.Header>

      <DashboardCard.Content display="flex" flexDirection="column" gap={3}>
        {/* Channel Switcher */}
        <Box className={styles.channelGrid}>
          <Button
            type="button"
            size="small"
            variant={channel === "whatsapp" ? "primary" : "secondary"}
            onClick={() => setChannel("whatsapp")}
          >
            <Box display="flex" alignItems="center" gap={1}>
              <MessageCircle size={14} />
              <FormattedMessage id="5ow6dg" defaultMessage="WhatsApp" />
            </Box>
          </Button>
          <Button
            type="button"
            size="small"
            variant={channel === "email" ? "primary" : "secondary"}
            onClick={() => setChannel("email")}
          >
            <Box display="flex" alignItems="center" gap={1}>
              <Mail size={14} />
              <FormattedMessage id="sy+pv5" defaultMessage="Email" />
            </Box>
          </Button>
        </Box>

        {channel === "whatsapp" ? (
          <Box display="flex" flexDirection="column" gap={1}>
            <Box display="flex" alignItems="center" gap={1}>
              <Phone size={13} />
              <Text size={2} color="default2">
                <FormattedMessage id="we3GW9" defaultMessage="Customer WhatsApp Number" />
              </Text>
            </Box>
            <Input
              size="small"
              value={phone}
              onChange={e => setPhone(e.target.value)}
              placeholder={intl.formatMessage({
                id: 'GImOSv',
                defaultMessage: "Enter 10-digit or +91 phone number",
              })}
            />
          </Box>
        ) : (
          <>
            <Box display="flex" flexDirection="column" gap={1}>
              <Box display="flex" alignItems="center" gap={1}>
                <Mail size={13} />
                <Text size={2} color="default2">
                  <FormattedMessage id="97l2MO" defaultMessage="Customer Email" />
                </Text>
              </Box>
              <Input
                size="small"
                type="email"
                value={email}
                onChange={e => setEmail(e.target.value)}
                placeholder={intl.formatMessage({
                  id: 'tAj1Iv',
                  defaultMessage: "Enter customer email address",
                })}
              />
            </Box>

            <Box display="flex" flexDirection="column" gap={1}>
              <Text size={2} color="default2">
                <FormattedMessage id="2af/fK" defaultMessage="Email Subject" />
              </Text>
              <Input
                size="small"
                value={emailSubject}
                onChange={e => {
                  setSelectedTemplateId("");
                  setEmailSubject(e.target.value);
                }}
                placeholder={intl.formatMessage({
                  id: 'F//H0e',
                  defaultMessage: "Enter email subject",
                })}
              />
            </Box>
          </>
        )}

        <Box display="flex" flexDirection="column" gap={1}>
          <Text size={2} color="default2">
            <FormattedMessage id="xTcicU" defaultMessage="Quick Templates" />
          </Text>
          <Box className={styles.templateGrid}>
            {WHATSAPP_ALERT_TEMPLATES.map(template => {
              const isActive = selectedTemplateId === template.id;

              return (
                <Button
                  key={template.id}
                  type="button"
                  size="small"
                  variant={isActive ? "primary" : "secondary"}
                  onClick={() => handleTemplateSelect(template.id)}
                >
                  {template.label}
                </Button>
              );
            })}
          </Box>
        </Box>

        <Box display="flex" flexDirection="column" gap={1}>
          <Text size={2} color="default2">
            <FormattedMessage id="T7Ry38" defaultMessage="Message" />
          </Text>
          <Textarea
            rows={6}
            value={message}
            onChange={e => {
              setSelectedTemplateId("");
              setMessage(e.target.value);
            }}
            placeholder={intl.formatMessage({
              id: '8sorFp',
              defaultMessage: "Write a message for the customer...",
            })}
          />
        </Box>

        {onLogNote && (
          <Checkbox
            checked={logToHistory}
            onCheckedChange={checked => setLogToHistory(Boolean(checked))}
          >
            <Text size={2} color="default2">
              <FormattedMessage id="ZL+bNI" defaultMessage="Also log in Order History" />
            </Text>
          </Checkbox>
        )}

        {channel === "whatsapp" ? (
          <Button
            type="button"
            variant="primary"
            className={styles.fullWidthBtn}
            onClick={handleSendWhatsApp}
            disabled={!canSendWhatsApp}
            style={{
              backgroundColor: canSendWhatsApp ? "#16a34a" : undefined,
              borderColor: canSendWhatsApp ? "#16a34a" : undefined,
              color: canSendWhatsApp ? "#ffffff" : undefined,
            }}
          >
            <Box display="flex" alignItems="center" justifyContent="center" gap={2}>
              <Send size={14} />
              <FormattedMessage id="6gJtMH" defaultMessage="Send on WhatsApp" />
            </Box>
          </Button>
        ) : (
          <Button
            type="button"
            variant="primary"
            className={styles.fullWidthBtn}
            onClick={handleSendEmail}
            disabled={!canSendEmail}
          >
            <Box display="flex" alignItems="center" justifyContent="center" gap={2}>
              <Mail size={14} />
              <FormattedMessage id="sZRjzc" defaultMessage="Send Email" />
            </Box>
          </Button>
        )}
      </DashboardCard.Content>
    </DashboardCard>
  );
};
