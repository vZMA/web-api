import express from 'express';
import getUser from '../middleware/getUser.js';
import auth from '../middleware/auth.js';
import microAuth from '../middleware/microAuth.js';
import axios from 'axios';
import zab from '../config/zab.js';
const router = express.Router();

import ControllerHours from '../models/ControllerHours.js';
import Feedback from '../models/Feedback.js';
import TrainingRequest from '../models/TrainingRequest.js';
import TrainingSession from '../models/TrainingSession.js';
import User from '../models/User.js';
import { DateTime as L } from 'luxon'

const months = ['', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const ratings = ["Unknown", "OBS", "S1", "S2", "S3", "C1", "C2", "C3", "I1", "I2", "I3", "SUP", "ADM"];

router.get('/admin', getUser, auth(['atm', 'datm', 'ta', 'fe', 'aec','ec', 'awm','wm']), async (req, res) => {
	try {
		const d = new Date();
		const thisMonth = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1))
		const nextMonth = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth()+1, 1))
		const totalTime = await ControllerHours.aggregate([
			{$match: {timeStart: {$gt: thisMonth, $lt: nextMonth}}},
			{$project: {length: {$subtract: ['$timeEnd', '$timeStart']}}},
			{$group: {_id: null, total: {$sum: '$length'}}}
		])

		const sessionCount = await ControllerHours.aggregate([
			{$match: {timeStart: {$gt: thisMonth, $lt: nextMonth}}},
			{$group: {_id: null, total: {$sum: 1}}}
		])

		const feedback = await Feedback.aggregate([
			{$match: {approved: true}},
			{$project: { month: {$month: "$createdAt"}, year: {$year: "$createdAt"}}},
			{$group: 
				{
					_id: {
						month: "$month",
						year: "$year"
					}, 
					total: { $sum: 1 },
					month: { $first: "$month" },
					year: { $first: "$year" },
				}
			},
			{$sort: {year: -1, month: -1}},
			{$limit: 12}
		]);

		const hours = await ControllerHours.aggregate([
			{
				$project: {
					length: {
						$subtract: ['$timeEnd', '$timeStart']
					},
					month: {
						$month: "$timeStart"
					},
					year: {
						$year: "$timeStart"
					}
				}
			},
			{
				$group: {
					_id: {        
						month: "$month",
						year: "$year"
					},
                    total: {$sum: '$length'},
					month: { $first: "$month" },
					year: { $first: "$year" },
                }
			},
			{$sort: {year: -1, month: -1}},
			{$limit: 12}
		]);
		
		for(const item of feedback) {
			item.month = months[item.month]
		}
		for(const item of hours) {
			item.month = months[item.month]
			item.total = Math.round(item.total/1000)
		}

		const homeCount = await User.countDocuments({member: true, vis: false});
		const visitorCount = await User.countDocuments({member: true, vis: true});
		const ratingCounts = await User.aggregate([
			{$match: {member: true}},
			{$group: {_id: "$rating", count: {$sum: 1}}},
			{$sort: {_id: -1}}
		])
		
		for(const item of ratingCounts) {
			item.rating = ratings[item._id];
		}

		res.stdRes.data.totalTime = Math.round(totalTime[0].total/1000);
		res.stdRes.data.totalSessions = Math.round(sessionCount[0].total);
		res.stdRes.data.feedback = feedback.reverse();
		res.stdRes.data.hours = hours.reverse();
		res.stdRes.data.counts = {
			home: homeCount,
			vis: visitorCount,
			byRating: ratingCounts.reverse()
		}
	}
	catch(e) {
		req.app.Sentry.captureException(e);
		res.stdRes.ret_det = e;
	}
	
	return res.json(res.stdRes);
})

router.get('/ins', getUser, auth(['atm', 'datm', 'ta', 'ins', 'mtr', 'wm']), async (req, res) => {
	try {
		let lastTraining = await TrainingSession.aggregate([
			{$group: {
				_id: "$studentCid",
				studentCid: {$first: "$studentCid"},
				lastSession: {$last: "$endTime"},
				milestoneCode: {$first: "$milestoneCode"}
			}},
			{$sort: {lastSession: 1}}
		]);

		let lastRequest = await TrainingRequest.aggregate([
			{$group: {
				_id: "$studentCid",
				studentCid: {$first: "$studentCid"},
				lastRequest: {$last: "$endTime"},
				milestoneCode: {$first: "$milestoneCode"}
			}},
			{$sort: {lastSession: 1}}
		]);

		await TrainingSession.populate(lastTraining, {path: 'student'})
		await TrainingSession.populate(lastTraining, {path: 'milestone'})
		await TrainingRequest.populate(lastRequest, {path: 'milestone'})

		const allHomeControllers = await User.find({member: true, vis: false, rating: {$lt: 5}}).select('-email -idsToken -discordInfo');
		const allCids = allHomeControllers.map(c => c.cid);
		lastTraining = lastTraining.filter(train => (train.student?.rating < 5 && train.student?.member && !train.student?.vis));
		const cidsWithTraining = lastTraining.map(train => train.studentCid);
		const cidsWithoutTraining = allCids.filter(cid => !cidsWithTraining.includes(cid))

		const controllersWithoutTraining = allHomeControllers.filter(c => cidsWithoutTraining.includes(c.cid));
		lastRequest = lastRequest.reduce((acc, cur) => {
			acc[cur.studentCid] = cur
			return acc;
		}, {})
		
		res.stdRes.data = {
			lastTraining,
			lastRequest,
			controllersWithoutTraining
		}
	} 
	catch(e) {
		req.app.Sentry.captureException(e);
		res.stdRes.ret_det = e;
	}
	
	return res.json(res.stdRes);
})

router.get('/activity', getUser, /*auth(['atm', 'datm', 'ta', 'fe', 'wm']),*/ async (req, res) => {
	try {
	/**
		const today = L.utc();
		const chkDate = today.minus({days: 31});
		const users = await User.find({member: true}).select('fname lname cid email rating oi vis createdAt roleCodes certCodes joinDate').populate('certifications').lean({virtuals: true});
		const activityReduced = {};
		const trainingReduced = {};
		const sessionsReduced = {};

		(await ControllerHours.aggregate([
			{$match: {timeStart: {$gt: chkDate}}},
			{$project: {
				length: {$subtract: ['$timeEnd', '$timeStart']},
				cid: 1
			}},
			{$group: {
				_id: "$cid",
				total: {$sum: "$length"}
			}}
		])).forEach(i => activityReduced[i._id] = i.total);
		(await TrainingRequest.aggregate([
			{$match: {startTime: {$gt: chkDate}}},
			{$group: {
				_id: "$studentCid",
				total: {$sum: 1}
			}}
		])).forEach(i => trainingReduced[i._id] = i.total);
		(await TrainingSession.aggregate([
			{$match: {startTime: {$gt: chkDate}}},
			{$group: {
				_id: "$studentCid",
				total: {$sum: 1}
			}}
		])).forEach(i => sessionsReduced[i._id] = i.total);
	 */

		const { startDate, endDate } = req.query;
		const startDateTime = startDate ? new Date(startDate) : L.utc().minus({ days: 30 }).toJSDate();
		const endDateTime = endDate ? new Date(endDate) : L.utc().toJSDate();

		const users = await User.find({ member: true }).select('fname lname cid email rating oi vis createdAt roleCodes certCodes joinDate').populate('certifications').lean({ virtuals: true });
		const activityReduced = {};
		const trainingReduced = {};
		const sessionsReduced = {};

		(await ControllerHours.aggregate([
			{ $match: { timeStart: { $gt: startDateTime, $lt: endDateTime } } },
			{ $project: { length: { $subtract: ['$timeEnd', '$timeStart'] }, cid: 1 } },
			{ $group: { _id: "$cid", total: { $sum: "$length" } } }
		])).forEach(i => activityReduced[i._id] = i.total);
		(await TrainingRequest.aggregate([
			{ $match: { startTime: { $gt: startDateTime, $lt: endDateTime } } },
			{ $group: { _id: "$studentCid", total: { $sum: 1 } } }
		])).forEach(i => trainingReduced[i._id] = i.total);
		(await TrainingSession.aggregate([
			{ $match: { startTime: { $gt: startDateTime, $lt: endDateTime } } },
			{ $group: { _id: "$studentCid", total: { $sum: 1 } } }
		])).forEach(i => sessionsReduced[i._id] = i.total);
		


		const userData = {};
		for(let user of users) {
			// Read-only against the cache. The cache is warmed elsewhere
			// (web-data-parser POSTs /stats/fifty/:cid on controller connect).
			// Do NOT call getFiftyData() inline here: on a cold/expired cache
			// that turns this report into hundreds of sequential, retrying
			// external VATSIM calls, which rate-limit and hang the request.
			const fiftyTime = await req.app.redis.get(`FIFTY:${user.cid}`) || 0;

			const totalTime = Math.round(activityReduced[user.cid] / 1000) || 0;
			const totalRequests = trainingReduced[user.cid] || 0;
			const totalSessions = sessionsReduced[user.cid] || 0;

			userData[user.cid] = {
				...user,
				totalTime,
				totalRequests,
				totalSessions,
				fiftyTime: Math.round(fiftyTime),
				tooLow: totalTime < 10800 && (user.joinDate ?? user.createdAt) < startDate,
				protected: user.isStaff || [835147,1236623,1183112,1035677,1104849,1100092,1090280,1278153,1350061,1305373].includes(user.cid)
			}
		}
		res.stdRes.data = Object.values(userData);
	}
	catch(e) {
		req.app.Sentry.captureException(e);
		res.stdRes.ret_det = e;
	}
	
	return res.json(res.stdRes);
})

router.post('/fifty/:cid', microAuth, async (req, res) => {
	try {
		const { redis } = req.app;
		const { cid } = req.params;
		const fiftyData = await getFiftyData(cid);
		redis.set(`FIFTY:${cid}`, fiftyData)
		redis.expire(`FIFTY:${cid}`, 86400)
	}
	catch(e) {
		req.app.Sentry.captureException(e);
		res.stdRes.ret_det = e;
	}
	
	return res.json(res.stdRes);
})

const getFiftyData = async cid => {
	const today = L.utc();
	
	// Calculate current quarter start date
	const currentQuarter = Math.ceil(today.month / 3);
	const quarterStartMonth = (currentQuarter - 1) * 3 + 1; // 1, 4, 7, or 10
	const chkDate = L.utc(today.year, quarterStartMonth, 1);
	
	const url = `https://api.vatsim.net/api/ratings/${cid}/atcsessions/?start=${chkDate.toISODate()}&group_by_callsign`;

	const attempts = 5;         // max retries
	const baseDelayMs = 750;    // initial backoff

	let lastErr;
	for (let i = 0; i < attempts; i++) {
		try {
			const { data: fiftyData } = await axios.get(url, {
				headers: { 'User-Agent': 'zab-stats-service/1.0' }
			});

			let total = 0;
			for (const session of (fiftyData.results || [])) {
				const callsignParts = (session.callsign || '').split('_');
				if (!zab.atcPos.includes(callsignParts[0])) {
					total += session.total_minutes_on_callsign || 0;
				}
			}
			return total;
		} catch (err) {
			lastErr = err;
			const status = err?.response?.status;
			if (status === 429 || status >= 500 || status === undefined) {
				let delayMs = baseDelayMs * Math.pow(2, i);
				const ra = err?.response?.headers?.['retry-after'];
				if (status === 429 && ra) {
					const seconds = Number(ra);
					if (Number.isFinite(seconds)) delayMs = seconds * 1000;
				}
				await new Promise(r => setTimeout(r, delayMs));
				continue;
			}
			throw err;
		}
	}
	throw lastErr;
};

export default router;