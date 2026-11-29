/** @type {import('next').NextConfig} */
module.exports = {
    reactStrictMode: true,
    async redirects() {
        return [{ source: "/auth/:path*", destination: "/", permanent: false }];
    },
    async headers() {
        return [
            {
                source: "/(.*)",
                headers: [
                    { key: "Content-Security-Policy", value: "img-src 'self' data: https: blob:;" },
                ],
            },
            {
                source: "/sw.js",
                headers: [{ key: "Cache-Control", value: "no-cache" }],
            },
            {
                source: "/api/:path*",
                headers: [{ key: "Cache-Control", value: "private, no-store" }],
            },
        ];
    },
};
