import e from 'express';
const router = e.Router();
import User from '../models/User.js';
import staffNotes from '../models/StaffNotes.js';
import trainerNotes from '../models/TrainerNotes.js';
import ControllerHours from '../models/ControllerHours.js';
import Role from '../models/Role.js';
import VisitApplication from '../models/VisitApplication.js';
import Absence from '../models/Absence.js';
import Notification from '../models/Notification.js';
import transporter from '../config/mailer.js';
import getUser from '../middleware/getUser.js';
import auth from '../middleware/auth.js';
import microAuth from '../middleware/microAuth.js';
import axios from 'axios';
import dotenv from 'dotenv';
import { DateTime as L } from 'luxon' 

dotenv.config();

router.get('/', async ({res}) => {
	try {
		const home = await User.find({vis: false, cid: { "$nin": [995625] }}).select('-email -idsToken -discordInfo').sort({
			rating: 'desc',
			lname: 'asc',

			fname: 'asc'
		}).populate({
			path: 'certifications',
			options: {
				sort: {order: 'desc'}
			}
		}).populate({
			path: 'roles',
			options: {
				sort: {order: 'asc'}
			}
		}).populate({
			path: 'absence',
			match: {
				expirationDate: {
					$gte: new Date()
				},
				deleted: false
			},
			select: '-reason'
		}).lean({virtuals: true});
	
		const visiting = await User.find({vis: true}).select('-email -idsToken -discordInfo').sort({
			rating: 'desc',
			lname: 'asc',
			fname: 'asc'
		}).populate({
			path: 'certifications',
			options: {
				sort: {order: 'desc'}
			}
		}).populate({
			path: 'roles',
			options: {
				sort: {order: 'asc'}
			}
		}).populate({
			path: 'absence',
			match: {
				expirationDate: {
					$gte: new Date()
				},
				deleted: false
			},
			select: '-reason'
		}).lean({virtuals: true});
	
		if(!home || !visiting) {
			throw {
				code: 503,
				message: "Unable to retrieve controllers"
			};
		}

		res.stdRes.data = {home, visiting};
	}
	catch(e) {
		req.app.Sentry.captureException(e);
		res.stdRes.ret_det = e;
	}
	
	return res.json(res.stdRes);
});

router.get(`/purge`, async (req, res) => {
	try {
		const deletedUsers = await User.deleteMany({
			member: false
		});
	} catch(e) {
		res.stdRes.ret_det = e;
	}
	
	return res.json(res.stdRes);
});

router.get('/staff', async (req, res) => {
	try {
		const users = await User.find().select('fname lname cid roleCodes').sort({
			lname: 'asc',
			fname: 'asc'
		})/*.populate({
			path: 'roles',
			options: {
				sort: {order: 'asc'}
			}
		})*/.lean();

		if(!users) {
			throw {
				code: 503,
				message: "Unable to retrieve staff members"
			};
		}

		const staff = {
			atm: {
				title: "Air Traffic Manager",
				code: "atm",
				users: []
			},
			datm: {
				title: "Deputy Air Traffic Manager",
				code: "datm",
				users: []
			},
			ta: {
				title: "Training Administrator",
				code: "ta",
				users: []
			},
			ata: {
				title: "Assistant Training Administrator",
				code: "ata",
				users: []
			},
			ec: {
				title: "Events Coordinator",
				code: "ec",
				users: []
			},
			aec: {
				title: "Assistant Events Coordinator",
				code: "aec",
				users: []
			},
			wm: {
				title: "Web Master",
				code: "wm",
				users: []
			},
			awm: {
				title: "Assistant Web Master",
				code: "awm",
				users: []
			},
			fe: {
				title: "Facility Engineer",
				code: "fe",
				users: []
			},
			afe: {
				title: "Assistant Facility Engineer",
				code: "afe",
				users: []
			},
			ins: {
				title: "Instructors",
				code: "instructors",
				users: []
			},
			mtr: {
				title: "Mentors",
				code: "training",
				users: []
			},
			dta: {
				title: "Deputy Training Administrator",
				code: "dta",
				users: []
			},
		};

		users.forEach(user => user.roleCodes.forEach(role => staff[role].users.push(user)));

		res.stdRes.data = staff;
	}
	catch(e) {
		req.app.Sentry.captureException(e);
		res.stdRes.ret_det = e;
	}
	
	return res.json(res.stdRes);
});

router.get('/role', async (req, res) => {
	try {
		const roles = await Role.find().lean();
		res.stdRes.data = roles;
	}
	catch(e) {
		req.app.Sentry.captureException(e);
		res.stdRes.ret_det = e;
	}
	
	return res.json(res.stdRes);
});
router.get('/controllers', async ({res}) => { // Controller list
	try {
		const controllers = await User.find({deletedAt: null, member: true}).sort('fname').select('fname lname cid rating vis _id').lean();
		res.stdRes.data = controllers;
	} catch(e) {
		req.app.Sentry.captureException(e);
		res.stdRes.ret_det = e;
	}

	return res.json(res.stdRes);
});
router.get('/ins-and-mts', async ({res}) => { // Controller list
	try {
		const instructors = await User.find({
            deletedAt: { $exists: false },
            member: true,
            roleCodes: { $in: ['ins', 'mtr'] }, // Filter by role codes
        })
        .sort('fname')
        .select('fname lname cid rating vis _id rolecode') // Include rolecode if needed
        .lean();
		res.stdRes.data = instructors;
	} catch(e) {
		req.app.Sentry.captureException(e);
		res.stdRes.ret_det = e;
	}

	return res.json(res.stdRes);
});
router.get('/oi', async (req, res) => {
	try {
		const oi = await User.find({deletedAt: null, member: true}).select('oi').lean();
		
		if(!oi) {
			throw {
				code: 503,
				message: "Unable to retrieve operating initials"
			};
		}

		res.stdRes.data = oi.map(oi => oi.oi);
	}
	catch(e) {
		req.app.Sentry.captureException(e);
		res.stdRes.ret_det = e;
	}
	
	return res.json(res.stdRes);
});

router.get('/visit', getUser, auth(['atm', 'datm', 'wm']), async ({res}) => {
	try {
		const applications = await VisitApplication.find({deletedAt: null, acceptedAt: null}).lean();
		res.stdRes.data = applications;
	} catch(e) {
		req.app.Sentry.captureException(e);
		res.stdRes.ret_det = e;
	}
	
	return res.json(res.stdRes);	
});

router.get('/absence', getUser, auth(['atm', 'datm', 'wm']), async(req, res) => {
	try {
		const absences = await Absence.find({
			expirationDate: {
				$gte: new Date()
			},
			deleted: false
		}).populate(
			'user', 'fname lname cid'
		).sort({
			expirationDate: 'asc'
		}).lean();

		res.stdRes.data = absences;
	} catch(e) {
		req.app.Sentry.captureException(e);
		res.stdRes.ret_det = e;
	}

	return res.json(res.stdRes);
});

router.post('/absence', getUser, auth(['atm', 'datm', 'wm']), async(req, res) => {
	try {
		if(!req.body || req.body.controller === '' || req.body.expirationDate === 'T00:00:00.000Z' || req.body.reason === '') {
			throw {
				code: 400,
				message: "You must fill out all required fields"
			}
		} 

		if(new Date(req.body.expirationDate) < new Date()) {
			throw {
				code: 400,
				message: "Expiration date must be in the future"
			}
		}

		await Absence.create(req.body);

		await Notification.create({
			recipient: req.body.controller,
			title: 'Leave of Absence granted',
			read: false,
			content: `You have been granted Leave of Absence until <b>${new Date(req.body.expirationDate).toLocaleString('en-US', {
				month: 'long', 
				day: 'numeric',
				year: 'numeric', 
				timeZone: 'UTC',
			})}</b>.`
		});

		await req.app.dossier.create({
			by: res.user.cid,
			affected: req.body.controller,
			action: `%b added a leave of absence for %a: ${req.body.reason}`
		});

	} catch(e) {
		req.app.Sentry.captureException(e);
		res.stdRes.ret_det = e;
	}

	return res.json(res.stdRes);
});

router.delete('/absence/:id', getUser, auth(['atm', 'datm', 'wm']), async(req, res) => {
	try {
		if(!req.params.id) {
			throw {
				code: 401,
				message: "Invalid request"
			}
		}

		const absence = await Absence.findOne({_id: req.params.id});
		await absence.delete();

		await req.app.dossier.create({
			by: res.user.cid,
			affected: absence.controller,
			action: `%b deleted the leave of absence for %a.`
		});
	} catch(e) {
		req.app.Sentry.captureException(e);
		res.stdRes.ret_det = e;
	}

	return res.json(res.stdRes);
});

router.get('/log', getUser, auth(['atm', 'datm', 'ata', 'ta', 'afe', 'fe', 'aec','ec', 'wm']), async (req, res) => {
	const page = +req.query.page || 1;
	const limit = +req.query.limit || 20;
	const amount = await req.app.dossier.countDocuments();

	try {
		const dossier = await req.app.dossier
		.find()
		.sort({
			createdAt: 'desc'
		}).skip(limit * (page - 1)).limit(limit).populate(
			'userBy', 'fname lname cid'
		).populate(
			'userAffected', 'fname lname cid'
		).lean();

		res.stdRes.data = {
			dossier,
			amount
		};
	}
	catch(e) {
		req.app.Sentry.captureException(e);
		res.stdRes.ret_det = e;
	}
	
	return res.json(res.stdRes);
})

router.get('/:cid', getUser, async (req, res) => {
	try {
		const user = await User.findOne({
			cid: req.params.cid
		}).select(
			'-idsToken -discordInfo -trainingMilestones'
		).populate('roles').populate('certifications').populate({
			path: 'absence',
			match: {
				expirationDate: {
					$gte: new Date()
				},
				deleted: false
			},
			select: '-reason'
		}).lean({virtuals: true});

		if(!user || [995625].includes(user.cid)) {
			throw {
				code: 503,
				message: "Unable to find controller"
			};
		}

		if(!res.user || !res.user.isStaff) {
			delete user.email;
		}

		res.stdRes.data = user;
	}
	catch(e) {
		req.app.Sentry.captureException(e);
		res.stdRes.ret_det = e;
	}
	
	return res.json(res.stdRes);
});

router.get('/stats/:cid', async (req, res) => {
	try {
		const controllerHours = await ControllerHours.find({cid: req.params.cid});
		const hours = {
			gtyear: {
				del: 0,
				gnd: 0,
				twr: 0,
				app: 0,
				ctr: 0
			}, 
			total: {
				del: 0,
				gnd: 0,
				twr: 0,
				app: 0,
				ctr: 0
			},
			sessionCount: controllerHours.length,
			sessionAvg: 0,
			months: [],
		};
		const pos = {
			del: 'del',
			gnd: 'gnd',
			twr: 'twr',
			dep: 'app',
			app: 'app',
			ctr: 'ctr'
		}
		const today = L.utc();
	
		const getMonthYearString = date => date.toFormat('LLL yyyy');
	
		for(let i = 0; i < 13; i++) {
			const theMonth = today.minus({months: i});
			const ms = getMonthYearString(theMonth)
			hours[ms] = {
				del: 0,
				gnd: 0,
				twr: 0,
				app: 0,
				ctr: 0
			};
			hours.months.push(ms);
		}
	
		for(const sess of controllerHours) {
			const thePos = sess.position.toLowerCase().match(/([a-z]{3})$/); // 🤮

			if(thePos) {
				const start = L.fromJSDate(sess.timeStart).toUTC();
				const end = L.fromJSDate(sess.timeEnd).toUTC();
				const type = pos[thePos[1]];
				const length = end.toFormat('X') - start.toFormat('X');
				let ms = getMonthYearString(start);
	
				if(!hours[ms]) {
					ms = 'gtyear';
				}
	
				hours[ms][type] += length;
				hours.total[type] += length;
			}
	
		}

		hours.sessionAvg = Math.round(Object.values(hours.total).reduce((acc, cv) => acc + cv)/hours.sessionCount);
		res.stdRes.data = hours;
	}

	catch(e) {
		req.app.Sentry.captureException(e);
		res.stdRes.ret_det = e;
	}

	return res.json(res.stdRes);
});

router.post('/notes/getnotes', async (req, res) => {
	try {
		const cid = req.body.cid;
		const page = req.body.page || 1;
		const limit = req.body.limit || 10;

		const count = await staffNotes.countDocuments({
			cid: {
				$eq: cid
			},
			deleted: false
		});

		const notes = await staffNotes.find({
			cid: {
				$eq: cid
			},
			deleted: false
		}).sort({updatedAt: "desc"}).skip(limit * (page - 1)).limit(limit).populate('author', 'fname lname').lean();

		res.stdRes.data = {
			amount: count,
			notes: notes
		};
	
		res.data = notes;
		}
	catch(e) {
		console.error(e);
		res.stdRes.ret_det = e;
	}

	return res.json(res.stdRes);
});

router.post('/notes/createnote', async (req, res) => {
	try {
		const notes = await staffNotes.create(req.body);

		await req.app.dossier.create({
			by: req.body.authorCid,
			affected: req.body.cid,
			action: `%b created a staff note for %a`
		});
		}
	catch(e) {
		console.error(e);
		res.stdRes.ret_det = e;
	}

	return res.json(res.stdRes);
});

router.post('/notes/gettnotes', async (req, res) => {
	try {
		const cid = req.body.cid;
		const page = req.body.page || 1;
		const limit = req.body.limit || 10;

		const count = await trainerNotes.countDocuments({
			cid: {
				$eq: cid
			},
			deleted: false
		});

		const notes = await trainerNotes.find({
			cid: {
				$eq: cid
			},
			deleted: false
		}).sort({updatedAt: "desc"}).skip(limit * (page - 1)).limit(limit).populate('author', 'fname lname').lean();

		res.stdRes.data = {
			amount: count,
			notes: notes
		};
	
		res.data = notes;
		}
	catch(e) {
		console.error(e);
		res.stdRes.ret_det = e;
	}

	return res.json(res.stdRes);
});

router.post('/notes/createtnote', async (req, res) => {
	try {
		const notes = await trainerNotes.create(req.body);

		await req.app.dossier.create({
			by: req.body.authorCid,
			affected: req.body.cid,
			action: `%b created a trainer note for %a`
		});
		}
	catch(e) {
		console.error(e);
		res.stdRes.ret_det = e;
	}

	return res.json(res.stdRes);
});

router.post('/visit', getUser, async (req, res) => {
	try {
		if(!res.user) {
			throw {
				code: 401,
				message: "Unable to verify user"
			};
		}

		if (!req.body.email || !req.body.facility || !req.body.reason) {
			throw {
				code: 400,
				message: "Missing required fields: email, facility, reason"
			};
		}

		const userData = {
			cid: res.user.cid,
			fname: res.user.fname,
			lname: res.user.lname,
			rating: res.user.ratingLong ?? res.user.rating ?? 'Unknown',
			email: req.body.email,
			home: req.body.facility,
			reason: req.body.reason
		}

		await VisitApplication.create(userData);
		
console.log(userData);

		await transporter.sendMail({
			to: req.body.email,
			from: {
				name: "Miami ARTCC",
				address: 'no-reply@zmaartcc.net'
			},
			subject: `Visiting Application Received | Miami ARTCC`,
			template: 'visitReceived',
			context: {
				name: `${res.user.fname} ${res.user.lname}`,
			}
		});
		await transporter.sendMail({
			to: 'atm@zmaartcc.net, datm@zmaartcc.net',
			from: {
				name: "Miami ARTCC",
				address: 'no-reply@zmaartcc.net'
			},
			subject: `New Visiting Application: ${res.user.fname} ${res.user.lname} | Miami ARTCC`,
			template: 'staffNewVisit',
			context: {
				user: userData
			}
		});
	}
	catch(e) {
		req.app.Sentry.captureException(e);
		res.stdRes.ret_det = e;
	}
	
	return res.json(res.stdRes);	
});

router.get('/visit/status', getUser, async (req, res) => {
	try {
		if(!res.user) {
			throw {
				code: 401,
				message: "Unable to verify user"
			};
		}
		const count = await VisitApplication.countDocuments({cid: res.user.cid, deleted: false});
		res.stdRes.data = count;
	} catch(e) {
		req.app.Sentry.captureException(e);
		res.stdRes.ret_det = e;
	}

	return res.json(res.stdRes);
});

router.put('/visit/:cid', getUser, auth(['atm', 'datm', 'wm']), async (req, res) => {
	try {
		await VisitApplication.delete({cid: req.params.cid});

		const user = await User.findOne({cid: req.params.cid});
		if(!user) throw { code: 404, message: "User not found" };

		const oi = await User.find({deletedAt: null, member: true}).select('oi').lean();
		const userOi = generateOperatingInitials(user.fname, user.lname, oi.map(oi => oi.oi))

		user.member = true;
		user.vis = true;
		user.oi = userOi;
		user.joinDate = new Date();		// A visitor should receive a join date when they are accepted to enable activity tracking

		await user.save();

		await axios.post(`https://api.vatusa.net/v2/facility/ZMA/roster/manageVisitor/${req.params.cid}?apikey=${process.env.VATUSA_API_KEY}`)

		await transporter.sendMail({
			to: user.email,
			from: {
				name: "Miami ARTCC",
				address: 'no-reply@zmaartcc.net'
			},
			subject: `Visiting Application Accepted | Miami ARTCC`,
			template: 'visitAccepted',
			context: {
				name: `${user.fname} ${user.lname}`,
			}
		});

		
		await req.app.dossier.create({
			by: res.user.cid,
			affected: user.cid,
			action: `%b approved the visiting application for %a.`
		});
	} 
	catch(e) {
		req.app.Sentry.captureException(e);
		res.stdRes.ret_det = e;
	}
	
	return res.json(res.stdRes);
});


router.delete('/visit/:cid', getUser, auth(['atm', 'datm', 'wm']), async (req, res) => {
	try {
		await VisitApplication.delete({cid: req.params.cid});

		const user = await User.findOne({cid: req.params.cid});
		if(!user) throw { code: 404, message: "User not found" };

		await transporter.sendMail({
			to: user.email,
			from: {
				name: "Miami ARTCC",
				address: 'no-reply@zmaartcc.net'
			},
			subject: `Visiting Application Rejected | Miami ARTCC`,
			template: 'visitRejected',
			context: {
				name: `${user.fname} ${user.lname}`,
				reason: req.body.reason
			}
		});
		await req.app.dossier.create({
			by: res.user.cid,
			affected: user.cid,
			action: `%b rejected the visiting application for %a: ${req.body.reason}`
		});
	} 
	catch(e) {
		req.app.Sentry.captureException(e);
		res.stdRes.ret_det = e;
	}
	
	return res.json(res.stdRes);
});

router.post('/:cid', microAuth, async (req, res) => {
	try {
		const user = await User.findOne({cid: req.params.cid});
		if(user) {
			throw {
				code: 409,
				message: "This user already exists"
			};
		}
		
		if(!req.body) {
			throw {
				code: 400,
				message: "No user data provided"
			};
		}

		const oi = await User.find({deletedAt: null, member: true}).select('oi').lean();
		const userOi = generateOperatingInitials(req.body.fname, req.body.lname, oi.map(oi => oi.oi))
		const {data} = await axios.get(`https://ui-avatars.com/api/?name=${userOi}&size=256&background=122049&color=ffffff`, {responseType: 'arraybuffer'});

		await req.app.s3.putObject({
			Bucket: 'zma-web/avatars',
			Key: `${req.body.cid}-default.png`,
			Body: data,
			ContentType: 'image/png',
			ACL: 'public-read',
			ContentDisposition: 'inline',
		}).promise();

		await User.create({
			...req.body,
			oi: userOi,
			avatar: `${req.body.cid}-default.png`,
		});

		const ratings = ['Unknown', 'OBS', 'S1', 'S2', 'S3', 'C1', 'C2', 'C3', 'I1', 'I2', 'I3', 'SUP', 'ADM'];

		await transporter.sendMail({
			to: "atm@zmaartcc.net; datm@zmaartcc.net; ta@zmaartcc.net",
			from: {
				name: "Miami ARTCC",
				address: 'no-reply@zmaartcc.net'
			},
			subject: `New ${req.body.vis ? 'Visitor' : 'Member'}: ${req.body.fname} ${req.body.lname} | Miami ARTCC`,
			template: 'newController',
			context: {
				name: `${req.body.fname} ${req.body.lname}`,
				email: req.body.email,
				cid: req.body.cid,
				rating: ratings[req.body.rating],
				vis: req.body.vis,
				type: req.body.vis ? 'visitor' : 'member',
				home: req.body.vis ? req.body.homeFacility : 'ZMA'
			}
		});

		await req.app.dossier.create({
			by: -1,
			affected: req.body.cid,
			action: `%a was created by an external service.`
		});
	}
	catch(e) {
		req.app.Sentry.captureException(e);
		res.stdRes.ret_det = e;
	}
		
	return res.json(res.stdRes);
});

router.put('/:cid/member', microAuth, async (req, res) => {
	try {
		const user = await User.findOne({cid: req.params.cid});

		if(!user) {
			throw {
				code: 400,
				message: "Unable to find user"
			};
		}

		const oi = await User.find({deletedAt: null, member: true}).select('oi').lean();

		user.member = req.body.member;
		user.oi = (req.body.member) ? generateOperatingInitials(user.fname, user.lname, oi.map(oi => oi.oi)) : null;
		user.joinDate = req.body.member ? new Date() : null;

		await user.save();

		
		await req.app.dossier.create({
			by: -1,
			affected: req.params.cid,
			action: `%a was ${req.body.member ? 'added to' : 'removed from'} the roster by an external service.`
		});
	}
	catch(e) {
		req.app.Sentry.captureException(e);
		res.stdRes.ret_det = e;
	}
		
	return res.json(res.stdRes);
})

router.put('/:cid/rating', microAuth, async (req, res) => {
	try {
		const user = await User.findOne({cid: req.params.cid});

		if(!user) {
			throw {
				code: 400,
				message: "Unable to find user"
			};
		}

		if (user.rating != req.body.rating) {
			user.rating = req.body.rating;
			
			await user.save();

			await req.app.dossier.create({
				by: -1,
				affected: req.params.cid,
				action: `%a was set as Rating ${req.body.rating} by an external service.`
			});
		};
	}
	catch(e) {
		req.app.Sentry.captureException(e);
		res.stdRes.ret_det = e;
	}
		
	return res.json(res.stdRes);
})

router.put('/:cid/lname', microAuth, async (req, res) => {
	try {
		const user = await User.findOne({cid: req.params.cid});

		if(!user) {
			throw {
				code: 400,
				message: "Unable to find user"
			};
		}

		if (user.lname != req.body.lname) {
			user.lname = req.body.lname;
			
			await user.save();

			await req.app.dossier.create({
				by: -1,
				affected: req.params.cid,
				action: `%a last name was set to ${req.body.lname} by an external service.`
			});
		};
	}
	catch(e) {
		req.app.Sentry.captureException(e);
		res.stdRes.ret_det = e;
	}
		
	return res.json(res.stdRes);
})
router.put('/:cid/visit', microAuth, async (req, res) => {
	try {
		const user = await User.findOne({cid: req.params.cid});

		if(!user) {
			throw {
				code: 400,
				message: "Unable to find user"
			};
		}

		user.vis = req.body.vis;
		user.joinDate = new Date();

		await user.save();

		await req.app.dossier.create({
			by: -1,
			affected: req.params.cid,
			action: `%a was set as a ${req.body.vis ? 'visiting controller' : 'home controller'} by an external service.`
		});
	}
	catch(e) {
		req.app.Sentry.captureException(e);
		res.stdRes.ret_det = e;
	}
		
	return res.json(res.stdRes);
})

router.put('/:cid', getUser, auth(['atm', 'datm', 'ta', 'fe', 'ec', 'wm', 'ins', 'mtr']), async (req, res) => {
	try {
		if(!req.body.form) {
			throw {
				code: 400,
				message: "No user data included"
			};
		}
		
		const {fname, lname, email, oi, roles, certs, vis, ableToRequestTraining, ableToStaffEvents} = req.body.form;
		const toApply = {
			roles: [],
			certifications: []
		};

		for(const [code, set] of Object.entries(roles)) {
			if(set) {
				toApply.roles.push(code);
			}
		}

		for(const [code, set] of Object.entries(certs)) {
			if(set) {
				toApply.certifications.push(code);
			}
		}

		const {data} = await axios.get(`https://ui-avatars.com/api/?name=${oi}&size=256&background=122049&color=ffffff`, {responseType: 'arraybuffer'});

		await req.app.s3.putObject({
			Bucket: 'zma-web/avatars',
			Key: `${req.params.cid}-default.png`,
			Body: data,
			ContentType: 'image/png',
			ACL: 'public-read',
			ContentDisposition: 'inline',
		}).promise();

		await User.findOneAndUpdate({cid: req.params.cid}, {
			fname,
			lname, 
			email,
			oi,
			vis,
			ableToRequestTraining,
			ableToStaffEvents,
			roleCodes: toApply.roles,
			certCodes: toApply.certifications,
		});

		await req.app.dossier.create({
			by: res.user.cid,
			affected: req.params.cid,
			action: `%a was updated by %b.`
		});
	}
	catch(e) {
		req.app.Sentry.captureException(e);
		res.stdRes.ret_det = e;
	}
	
	return res.json(res.stdRes);
});

router.delete('/:cid', getUser, auth(['atm', 'datm', 'wm']), async (req, res) => {
	try {
		if(!req.body.reason) {
			throw {
				code: 400,
				message: "You must specify a reason"
			};
		}

		const user = await User.findOneAndUpdate({cid: req.params.cid}, {
			member: false
		});

		if(user.vis) {
			await axios.delete(`https://api.vatusa.net/v2/facility/ZMA/roster/manageVisitor/${req.params.cid}`, {
				params: {
					apikey: process.env.VATUSA_API_KEY,
				},
				data: {
					reason: req.body.reason
//					by: req.user.cid			// Added to fix delete bug.  Thanks ZAU!
				}
			});
		} else {
			await axios.delete(`https://api.vatusa.net/v2/facility/ZMA/roster/${req.params.cid}` , {
				params: {
					apikey: process.env.VATUSA_API_KEY,
				},
				data: {
					reason: req.body.reason,
					by: res.user.cid		// Added to fix delete bug.  Thanks ZAU!
				}
			});
		}

		await req.app.dossier.create({
			by: res.user.cid,
			affected: req.params.cid,
			action: `%a was removed from the roster by %b: ${req.body.reason}`
		});
	}
	catch(e) {
		req.app.Sentry.captureException(e);
		res.stdRes.ret_det = e;
	}
	
	return res.json(res.stdRes);
});

/**
 * Generates a pair of operating initials for a new controller.
 * @param fname User's first name.
 * @param lname User's last name.
 * @param usedOi Array of currently used OI
 * @return A two character set of operating initials (e.g. RA).
 */
const generateOperatingInitials = (fname, lname, usedOi) => {
	let operatingInitials;
	const MAX_TRIES = 10;

	operatingInitials = `${fname.charAt(0).toUpperCase()}${lname.charAt(0).toUpperCase()}`;
	
	if(!usedOi.includes(operatingInitials)) {
		return operatingInitials;
	}
	
	operatingInitials = `${lname.charAt(0).toUpperCase()}${fname.charAt(0).toUpperCase()}`;
	
	if(!usedOi.includes(operatingInitials)) {
		return operatingInitials;
	}

	const chars = `${lname.toUpperCase()}${fname.toUpperCase()}`;

	let tries = 0;

	do {
		operatingInitials = random(chars, 2);
		tries++;
	} while(usedOi.includes(operatingInitials) && tries < MAX_TRIES);

	if(!usedOi.includes(operatingInitials)) {
		return operatingInitials;
	}

	tries = 0;

	do {
		operatingInitials = random('ABCDEFGHIJKLMNOPQRSTUVWXYZ', 2);
		tries++;
	} while(usedOi.includes(operatingInitials) && tries < MAX_TRIES);

	if(!usedOi.includes(operatingInitials)) {
		return operatingInitials;
	}

	return false;
};

/**
 * Selects a number of random characters from a given string.
 * @param str String of characters to select from.
 * @param len Number of characters to select.
 * @return String of selected characters.
 */
const random = (str, len) => {
	let ret = '';
	for (let i = 0; i < len; i++) {
		ret = `${ret}${str.charAt(Math.floor(Math.random() * str.length))}`;
	}
	return ret;
};

export default router;