import { Button } from '../ui/button.jsx';

export function DemoButton({ children, variant = 'primary', className = '', ...props }) {
  const mappedVariant = variant === 'primary'
    ? 'default'
    : variant === 'danger'
      ? 'destructive'
      : variant;

  return <Button variant={mappedVariant} className={className} {...props}>{children}</Button>;
}
