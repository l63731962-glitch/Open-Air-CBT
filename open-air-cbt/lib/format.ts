export const fmt = (n: number) => (Math.abs(n) >= 100 ? Math.round(n) : Math.round(n * 10) / 10).toLocaleString("en-NG");
export const naira = (n: number) => "₦" + Math.round(n).toLocaleString("en-NG");
export const nairaK = (kobo: number) => naira(kobo / 100);
export const usd = (n: number) => "$" + (Math.round(n * 100) / 100).toLocaleString("en-US");
export const mb = (bytes: number) => (bytes / 1e6 >= 1000 ? (bytes / 1e9).toFixed(2) + " GB" : (bytes / 1e6).toFixed(1) + " MB");
