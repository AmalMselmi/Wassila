export default function Alert({ type = 'info', children }) {
  return (
    <p className={`alert alert-${type}`} role={type === 'error' ? 'alert' : 'status'}>
      {children}
    </p>
  );
}