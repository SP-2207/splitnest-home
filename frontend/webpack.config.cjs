const path = require('node:path')
const HtmlWebpackPlugin = require('html-webpack-plugin')
const webpack = require('webpack')
const dotenv = require('dotenv')

dotenv.config({ path: path.resolve(__dirname, '.env.local') })

const firebaseValues = {
  apiKey: process.env.SPLITNEST_FIREBASE_API_KEY,
  authDomain: process.env.SPLITNEST_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.SPLITNEST_FIREBASE_PROJECT_ID,
  appId: process.env.SPLITNEST_FIREBASE_APP_ID,
}
const firebaseConfig = Object.values(firebaseValues).every(Boolean) ? firebaseValues : null

module.exports = (_env, argv) => {
  const isProduction = argv.mode === 'production'

  return {
    entry: './src/main.tsx',
    output: {
      path: path.resolve(__dirname, 'dist'),
      filename: 'assets/[name].[contenthash:8].js',
      publicPath: '/',
      clean: true,
    },
    resolve: {
      extensions: ['.tsx', '.ts', '.js'],
    },
    module: {
      rules: [
        {
          test: /\.tsx?$/,
          exclude: /node_modules/,
          use: {
            loader: 'babel-loader',
            options: {
              presets: [
                ['@babel/preset-env', { targets: 'defaults', modules: false }],
                ['@babel/preset-react', { runtime: 'automatic', development: !isProduction }],
                '@babel/preset-typescript',
              ],
            },
          },
        },
        {
          test: /\.css$/,
          use: ['style-loader', 'css-loader'],
        },
      ],
    },
    plugins: [
      new HtmlWebpackPlugin({
        template: path.resolve(__dirname, 'index.html'),
      }),
      new webpack.DefinePlugin({
        __SPLITNEST_FIREBASE_CONFIG__: JSON.stringify(firebaseConfig),
      }),
    ],
    devtool: isProduction ? 'source-map' : 'eval-cheap-module-source-map',
    devServer: {
      host: '127.0.0.1',
      port: 5173,
      hot: true,
      historyApiFallback: true,
      static: {
        directory: path.resolve(__dirname, 'public'),
      },
    },
  }
}
