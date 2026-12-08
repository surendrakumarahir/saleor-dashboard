import styles from "./StatusHubPage.module.css";

type BadgeVariant = "success" | "warning" | "danger" | "info" | "purple";

interface StatusBadgeProps {
  label: string;
  variant: BadgeVariant;
}

const variantClassMap: Record<BadgeVariant, string> = {
  success: styles.pillSuccess,
  warning: styles.pillWarning,
  danger: styles.pillDanger,
  info: styles.pillInfo,
  purple: styles.pillPurple,
};

export const StatusBadge = ({ label, variant }: StatusBadgeProps) => (
  <span className={`${styles.pillBadge} ${variantClassMap[variant]}`}>{label}</span>
);
