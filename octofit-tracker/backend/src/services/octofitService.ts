import { Activity, Team, User, Workout } from '../models/index.js';
import mongoose from 'mongoose';

function httpError(message: string, status: number) {
  return Object.assign(new Error(message), { status });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export async function listActivities() {
  return Activity.find().lean();
}

export async function createActivity(input: unknown) {
  if (!isRecord(input)) throw httpError('Invalid activity', 400);
  const { userId, teamId, type, minutes } = input;
  if (
    typeof userId !== 'string' || !mongoose.isValidObjectId(userId)
    || typeof teamId !== 'string' || !mongoose.isValidObjectId(teamId)
    || typeof type !== 'string' || type.trim() === ''
    || typeof minutes !== 'number' || !Number.isFinite(minutes) || minutes <= 0
  ) throw httpError('Invalid activity', 400);

  const [user, team] = await Promise.all([
    User.findById(userId).select('_id').lean(),
    Team.findById(teamId).select('_id').lean(),
  ]);
  if (!user || !team) throw httpError('User or team not found', 404);

  return Activity.create({
    user: userId,
    team: teamId,
    type: type.trim(),
    minutes,
    points: minutes,
    occurredAt: new Date(),
  });
}

export async function listTeams() {
  return Team.find().lean();
}

export async function createTeam(input: unknown) {
  if (!isRecord(input) || typeof input.name !== 'string' || input.name.trim() === '') {
    throw httpError('Team name is required', 400);
  }
  if (typeof input.mascot !== 'string' || input.mascot.trim() === '') {
    throw httpError('Team mascot is required', 400);
  }
  const members = Array.isArray(input.members)
    ? input.members.filter((member): member is string => typeof member === 'string' && mongoose.isValidObjectId(member))
    : [];
  if (Array.isArray(input.members) && members.length !== input.members.length) {
    throw httpError('Invalid team member', 400);
  }
  return Team.create({ name: input.name.trim(), mascot: input.mascot.trim(), members });
}

export async function getLeaderboard() {
  const teams = await Team.find().lean();
  const totals = await Activity.aggregate<{ _id: mongoose.Types.ObjectId; totalPoints: number }>([
    { $group: { _id: '$team', totalPoints: { $sum: '$points' } } },
  ]);
  const totalsByTeam = new Map(totals.map((entry) => [entry._id.toString(), entry.totalPoints]));
  return teams
    .map((team) => ({
      teamName: team.name,
      totalPoints: totalsByTeam.get(team._id.toString()) ?? 0,
    }))
    .sort((left, right) => right.totalPoints - left.totalPoints)
    .map((entry, index) => ({ ...entry, rank: index + 1 }));
}

export async function suggestWorkouts(userEmail: string) {
  const user = await User.findOne({ email: userEmail }).lean();
  if (!user) throw httpError('User not found', 404);

  const recentActivity = await Activity.find({ user: user._id }).sort({ occurredAt: -1 }).limit(1).lean();
  const goal = typeof user.fitnessGoal === 'string' ? user.fitnessGoal : '';
  const activityType = recentActivity[0]?.type ?? '';
  const focus = activityType === 'run' || activityType === 'cycle' ? 'endurance'
    : activityType === 'strength' ? 'strength'
    : goal;

  const suggestions = await Workout.find({ focus }).limit(1).lean();
  if (suggestions.length === 0) throw httpError('No matching workouts', 404);
  return suggestions.map((workout) => ({
    ...workout,
    reason: `Matches ${activityType || goal || 'your'} activity and ${focus} goal.`,
  }));
}

export { User };
