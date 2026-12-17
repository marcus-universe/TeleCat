import { combineRgb } from '@companion-module/base'
import { findPage, outputState, resolveTarget, targetOption } from './targets.js'

/** true if the condition holds for at least one output of the target */
function any(self, target, test) {
	return resolveTarget(self.connection?.clients ?? [], target).some((output) => {
		const state = outputState(output)
		return !!state && test(state, output)
	})
}

export function UpdateFeedbacks(self) {
	const clients = self.connection?.clients ?? []
	const target = targetOption(clients)

	self.setFeedbackDefinitions({
		playing: {
			name: 'Playing',
			description: 'The target is scrolling (with "All": at least one instance)',
			type: 'boolean',
			defaultStyle: { bgcolor: combineRgb(0, 160, 70), color: combineRgb(255, 255, 255) },
			options: [target],
			callback: (feedback) => any(self, feedback.options.target, (state) => state.playing),
		},
		reverse: {
			name: 'Scrolling backwards',
			type: 'boolean',
			defaultStyle: { bgcolor: combineRgb(200, 120, 0), color: combineRgb(255, 255, 255) },
			options: [target],
			callback: (feedback) => any(self, feedback.options.target, (state) => !state.direction),
		},
		page: {
			name: 'Page is shown',
			type: 'boolean',
			defaultStyle: { bgcolor: combineRgb(96, 56, 255), color: combineRgb(255, 255, 255) },
			options: [target, { id: 'page', type: 'textinput', label: 'Page name or #position', default: '#1' }],
			callback: (feedback) => any(self, feedback.options.target, (state, output) => findPage(output.client, feedback.options.page)?.id === state.pageId),
		},
		online: {
			name: 'Instance is online',
			type: 'boolean',
			defaultStyle: { bgcolor: combineRgb(0, 110, 180), color: combineRgb(255, 255, 255) },
			options: [target],
			callback: (feedback) => resolveTarget(self.connection?.clients ?? [], feedback.options.target).length > 0,
		},
	})
}
