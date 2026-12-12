import path from 'node:path'

// Keep localhost development separate from the Atlas database used by deployment.
process.env.NODE_ENV = 'development'
process.env.PORT = '5001'
process.env.MONGODB_URI = 'mongodb://127.0.0.1:1/invoxa_localhost_dev'
process.env.INVOXA_DATA_FILE = path.resolve('data/temp/localhost-dev-database.json')

await import('./index.js')
