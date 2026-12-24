/**
 * Mongoose module.
 * @file модуль базы данных
 * @module core/mongoose
 * @author  biaochenxuying <https://github.com/biaochenxuying>
 */

const consola = require('consola')
const CONFIG = require('../app.config.js')
const mongoose = require('mongoose')

// mongoose
exports.mongoose = mongoose

// connect
exports.connect = () => {
	// Подключаемся к базе данных
	mongoose.connect(CONFIG.MONGODB.uri).catch(() => {
		// The connection error listener below handles initial failures too.
	})

	// ошибка соединения
	mongoose.connection.on('error', error => {
		consola.warn('Ошибка подключения к базе данных!', error)
	})

	// соединение установлено
	mongoose.connection.once('open', () => {
		consola.ready('Соединение с базой данных успешно!')
	})

	// возвращаемся к экземпляру
	return mongoose
}
