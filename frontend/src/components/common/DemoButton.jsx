// Nút minh họa dùng tạm ở D1–D4. Role A thay bằng shadcn/ui trong A-02.
const styles = {
  primary: 'bg-brand text-white hover:bg-brand-dark focus-visible:outline-blue-600',
  secondary: 'bg-white text-slate-900 border border-slate-300 hover:bg-slate-50 focus-visible:outline-slate-700',
  danger: 'bg-red-600 text-white hover:bg-red-700 focus-visible:outline-red-600',
};
export function DemoButton({ children, variant = 'primary', className = '', ...props }) {
  return (
    <button
      className={`rounded-lg px-4 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50 ${styles[variant] || styles.primary} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}
