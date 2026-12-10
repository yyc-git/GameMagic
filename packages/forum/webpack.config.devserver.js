const config = require('./webpack.config.js');
module.exports = {
    ...config,
    devServer: {
        ...config.devServer,
        port: 8094,
    },
};
