export interface ErrorStateProps {
  title: string;
  message: string;
  /** Leave it out when trying again cannot help. */
  onRetry?: () => void;
  isRetrying?: boolean;
}
