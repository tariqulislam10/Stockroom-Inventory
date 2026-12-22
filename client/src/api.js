const API_URL =
  import.meta.env.VITE_API_URL ||
  (import.meta.env.DEV ? "http://localhost:4000/api" : "/api");

export async function api(path, options = {}) {
  const token = localStorage.getItem("stockroom.token");
  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });
  if (response.status === 204) return null;
  const contentType = response.headers.get("content-type") || "";
  if (!response.ok) {
    const error = contentType.includes("json")
      ? await response.json()
      : { error: "Request failed." };
    throw new Error(error.error || "Request failed.");
  }
  return contentType.includes("json") ? response.json() : response.blob();
}

export const send = (path, method, body) =>
  api(path, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
