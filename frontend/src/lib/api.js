const baseURL = import.meta.env.VITE_API_BASE_URL || '/api/v1';
export async function getHealth() {
  const response = await fetch(`${baseURL}/health`);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}
