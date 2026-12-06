import { createContext, useContext, useMemo, useState } from 'react';

const Context = createContext(null);

// QR and manual bearer credentials exist ONLY in React memory; never in URL/localStorage.
export function TicketSessionProvider({ children, initialData = null }) {
  const [verifiedData, setVerifiedData] = useState(initialData);
  const value = useMemo(() => ({ verifiedData, setVerifiedData }), [verifiedData]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useTicketSession() {
  const session = useContext(Context);
  if (!session) throw new Error('TicketSessionProvider is missing');
  return session;
}
