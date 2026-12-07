export function ErrorNotice({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <p className="error-notice" role="alert">
      {error instanceof Error
        ? error.message
        : "Something went wrong. Please try again."}
    </p>
  );
}
