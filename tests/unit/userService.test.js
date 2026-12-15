/******************************************************************************
 * @fileoverview Unit Tests for User Profile Domain Service (`src/services/userService.js`)
 *
 * Uses `mock.method()` to isolate `userModel`. Verifies delegation to safe
 * public projections (zero password hashes) and automatic reset of
 * `is_verified = false` whenever a user updates their email address.
 *****************************************************************************/

const { describe, it, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');

const userModel = require('../../src/models/userModel');
const userService = require('../../src/services/userService');

describe('userService.js — Profile Retrieval & Email Re-Verification Rules', () => {
    afterEach(() => {
        mock.restoreAll();
    });

    describe('listUsers() & getUserProfile()', () => {
        it('delegates listUsers() and getUserProfile() to safe public model projections', async () => {
            const allMock = mock.method(userModel, 'getAllUsers', async () => [
                { id: 1, email: 'admin@test.local', role: 'admin' }
            ]);
            const byIdMock = mock.method(userModel, 'getPublicUserById', async () => ({
                id: 1,
                email: 'admin@test.local',
                role: 'admin'
            }));

            const list = await userService.listUsers({ limit: 20, offset: 10 });
            const profile = await userService.getUserProfile(1);

            assert.equal(list.length, 1);
            assert.deepEqual(allMock.mock.calls[0].arguments, [20, 10]);
            assert.equal(profile.id, 1);
            assert.deepEqual(byIdMock.mock.calls[0].arguments, [1]);
        });
    });

    describe('updateUserProfile()', () => {
        it('returns not_found without running UPDATE when target user does not exist', async () => {
            mock.method(userModel, 'getPublicUserById', async () => null);
            const updateSpy = mock.method(userModel, 'updateUserProfileById', async () => ({}));

            const result = await userService.updateUserProfile(999, {
                firstName: 'Ghost',
                lastName: 'User',
                email: 'ghost@test.local'
            });

            assert.deepEqual(result, { status: 'not_found' });
            assert.equal(updateSpy.mock.callCount(), 0);
        });

        it('resets isVerified=false atomically when the user changes their email address', async () => {
            let calls = 0;
            mock.method(userModel, 'getPublicUserById', async () => {
                calls += 1;
                if (calls === 1) {
                    return {
                        id: 5,
                        first_name: 'Ana',
                        last_name: 'Silva',
                        email: 'old@test.local',
                        is_verified: 1
                    };
                }
                return {
                    id: 5,
                    first_name: 'Ana',
                    last_name: 'Silva',
                    email: 'new@test.local',
                    is_verified: 0
                };
            });
            const updateSpy = mock.method(userModel, 'updateUserProfileById', async () => ({
                affectedRows: 1
            }));

            const result = await userService.updateUserProfile(5, {
                firstName: 'Ana',
                lastName: 'Silva',
                email: 'new@test.local'
            });

            assert.equal(result.status, 'updated');
            assert.equal(result.emailChanged, true);
            assert.equal(result.user.is_verified, 0);
            assert.match(result.verificationUrl, /\/verificar-conta\?verificationToken=/);
            assert.deepEqual(updateSpy.mock.calls[0].arguments, [
                5,
                {
                    firstName: 'Ana',
                    lastName: 'Silva',
                    email: 'new@test.local',
                    isVerified: false
                }
            ]);
        });

        it('preserves verification status when only name fields change (same email)', async () => {
            mock.method(userModel, 'getPublicUserById', async () => ({
                id: 5,
                first_name: 'Ana',
                last_name: 'Souza',
                email: 'same@test.local',
                is_verified: 1
            }));
            const updateSpy = mock.method(userModel, 'updateUserProfileById', async () => ({
                affectedRows: 1
            }));

            const result = await userService.updateUserProfile(5, {
                firstName: 'Ana',
                lastName: 'Souza',
                email: 'same@test.local'
            });

            assert.equal(result.status, 'updated');
            assert.equal(result.emailChanged, false);
            assert.equal(result.verificationUrl, null);
            assert.equal('isVerified' in updateSpy.mock.calls[0].arguments[1], false);
        });

        it('translates MySQL ER_DUP_ENTRY into domain status email_in_use', async () => {
            mock.method(userModel, 'getPublicUserById', async () => ({
                id: 5,
                first_name: 'Ana',
                last_name: 'Souza',
                email: 'old@test.local',
                is_verified: 1
            }));
            mock.method(userModel, 'updateUserProfileById', async () => {
                const err = new Error('Duplicate entry');
                err.code = 'ER_DUP_ENTRY';
                throw err;
            });

            const result = await userService.updateUserProfile(5, {
                firstName: 'Ana',
                lastName: 'Souza',
                email: 'taken@test.local'
            });

            assert.deepEqual(result, { status: 'email_in_use' });
        });
    });
});
