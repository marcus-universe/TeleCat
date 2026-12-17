import { combineRgb } from '@companion-module/base'
import { ALL } from './targets.js'

const WHITE = combineRgb(255, 255, 255)
const DARK = combineRgb(20, 20, 24)

function button(category, name, text, actionId, feedbacks = [], bgcolor = DARK) {
	return {
		type: 'button',
		category,
		name,
		style: { text, size: '18', color: WHITE, bgcolor },
		steps: [{ down: [{ actionId, options: { target: ALL } }], up: [] }],
		feedbacks,
	}
}

export function UpdatePresets(self) {
	const playing = { feedbackId: 'playing', options: { target: ALL }, style: { bgcolor: combineRgb(0, 160, 70), color: WHITE } }
	const reverse = { feedbackId: 'reverse', options: { target: ALL }, style: { bgcolor: combineRgb(200, 120, 0), color: WHITE } }
	self.setPresetDefinitions({
		toggle_play: button('Playback', 'Play / Stop', 'PLAY\\nSTOP', 'toggle_play', [playing]),
		play: button('Playback', 'Play', 'PLAY', 'play', [playing]),
		stop: button('Playback', 'Stop', 'STOP', 'stop', [], combineRgb(150, 30, 30)),
		direction: button('Playback', 'Direction', 'DIR', 'toggle_direction', [reverse]),
		speed_up: button('Speed', 'Faster', 'SPEED\\n+', 'speed_up'),
		speed_down: button('Speed', 'Slower', 'SPEED\\n−', 'speed_down'),
		jump_start: button('Navigation', 'To start', 'START', 'jump_start'),
		jump_end: button('Navigation', 'To end', 'END', 'jump_end'),
		scroll_up: button('Navigation', 'Scroll up', 'UP', 'scroll_up'),
		scroll_down: button('Navigation', 'Scroll down', 'DOWN', 'scroll_down'),
		next_page: button('Pages', 'Next page', 'PAGE\\n▶', 'next_page'),
		prev_page: button('Pages', 'Previous page', 'PAGE\\n◀', 'prev_page'),
	})
}
