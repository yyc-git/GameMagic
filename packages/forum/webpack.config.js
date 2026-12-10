const fs = require('fs');
const path = require('path');
const webpack = require('webpack');
const HtmlWebpackPlugin = require('html-webpack-plugin');
const MiniCssExtractPlugin = require('mini-css-extract-plugin');
const CopyWebpackPlugin = require('copy-webpack-plugin');

const isDev = process.env.NODE_ENV === 'development';
const isProd = process.env.NODE_ENV === 'production';

// D7：admin 口令只存盐+哈希+迭代数，来自 gitignored 的 config/admin-auth.local.json。
// 文件缺失时注入空串并告警；绝不硬编码口令。
let adminAuth = { saltHex: '', hashHex: '', iterations: 210000 };
try {
    const raw = fs.readFileSync(path.resolve(__dirname, 'config/admin-auth.local.json'), 'utf8');
    const parsed = JSON.parse(raw);
    adminAuth = {
        saltHex: typeof parsed.saltHex === 'string' ? parsed.saltHex : '',
        hashHex: typeof parsed.hashHex === 'string' ? parsed.hashHex : '',
        iterations: Number(parsed.iterations) || 210000,
    };
} catch (e) {
    console.warn('[webpack] config/admin-auth.local.json 缺失或不可读；admin 登录将因缺少注入哈希而失败。请运行 `yarn generate:admin-auth`。');
}

module.exports = {
    mode: isDev ? 'development' : 'production',
    entry: './src/index.tsx',
    output: {
        path: path.resolve(__dirname, 'dist'),
        filename: isDev ? 'js/[name].js' : 'js/[name].[contenthash:8].js',
        chunkFilename: 'js/[name].[contenthash:8].chunk.js',
        publicPath: isDev ? '/' : 'auto',
        clean: true,
    },
    resolve: {
        extensions: ['.ts', '.tsx', '.js', '.jsx', '.json'],
    },
    module: {
        rules: [
            {
                test: /\.tsx?$/,
                use: 'ts-loader',
                exclude: /node_modules/,
            },
            {
                test: /\.scss$/,
                use: [
                    isDev ? 'style-loader' : MiniCssExtractPlugin.loader,
                    'css-loader',
                    {
                        loader: 'sass-loader',
                        options: {
                            api: 'modern',
                            sassOptions: {
                                quietDeps: true,
                            },
                        },
                    },
                ],
            },
            {
                test: /\.css$/,
                use: [
                    isDev ? 'style-loader' : MiniCssExtractPlugin.loader,
                    'css-loader',
                ],
            },
            {
                test: /\.(png|jpe?g|gif|svg|woff2?)$/,
                type: 'asset',
                parser: {
                    dataUrlCondition: {
                        maxSize: 8 * 1024,
                    },
                },
            },
        ],
    },
    plugins: [
        new HtmlWebpackPlugin({
            template: './public/index.html',
            favicon: 'public/favicon.ico',
            hash: true,
        }),
        ...(isProd ? [new MiniCssExtractPlugin({
            filename: 'css/[name].[contenthash:8].css',
        })] : []),
        new CopyWebpackPlugin({
            patterns: [
                { from: 'public/robots.txt', to: 'robots.txt' },
            ],
        }),
        new webpack.DefinePlugin({
            __IS_LOCAL__: JSON.stringify(isDev),
            __GM_ADMIN_SALT__: JSON.stringify(adminAuth.saltHex),
            __GM_ADMIN_HASH__: JSON.stringify(adminAuth.hashHex),
            __GM_ADMIN_ITER__: JSON.stringify(adminAuth.iterations),
        }),
    ],
    devServer: {
        port: 8094,
        hot: true,
        historyApiFallback: true,
        static: {
            directory: path.join(__dirname, 'public'),
        },
        proxy: [],
    },
    devtool: isDev ? 'eval-source-map' : 'source-map',
};
