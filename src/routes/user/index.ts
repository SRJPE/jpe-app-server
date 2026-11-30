import { Router } from 'express'
import { DeviceCodeCredential } from '@azure/identity'
import 'isomorphic-fetch'
import { Client } from '@microsoft/microsoft-graph-client'
import { TokenCredentialAuthenticationProvider } from '@microsoft/microsoft-graph-client/authProviders/azureTokenCredentials'
import {
  getAllGraphUsers,
  getCurrentUser,
  logOutUser,
  changeUserPassword,
  patchUser,
  createNewUser,
} from '../../services/microsoftGraph'
import { isAuthorized, requireLead } from '../../middleware/auth-middleware'

const userRouter = Router({ mergeParams: true })

export default (mainRouter: Router) => {
  mainRouter.use('/user', userRouter)

  // @azure/identity
  const credential = new DeviceCodeCredential({
    tenantId: process.env.TENANT_ID,
    clientId: process.env.CLIENT_ID,
    userPromptCallback: (info) => {
      console.log(info.message)
    },
  })

  // @microsoft/microsoft-graph-client/authProviders/azureTokenCredentials
  const authProvider = new TokenCredentialAuthenticationProvider(credential, {
    scopes: ['User.Read'],
  })

  const graphClient = Client.initWithMiddleware({ authProvider: authProvider })

  // Lists every B2C user in the tenant — leads-only, matching the mobile
  // app's existing (client-side-only) "Add New User" lead gate.
  userRouter.get('/', requireLead(), async (req, res) => {
    try {
      const test = await getAllGraphUsers()
      res.status(200).send(test)
    } catch (error) {
      console.error(error)
      res.status(400).send({ error, label: 'Baddd' })
    }
  })

  // azureUid comes from isAuthenticated's already-verified access token
  // (res.locals), not a client-supplied header decoded without checking its
  // signature - any signed-in user could previously forge an `idtoken`
  // header to read another user's name/email.
  userRouter.get('/current', async (req, res) => {
    try {
      const { azureUid } = res.locals

      const user = await getCurrentUser(azureUid)

      const userEmailIdentity = user.identities.find(
        (identity) => identity.signInType === 'emailAddress',
      )

      if (!userEmailIdentity) {
        return res
          .status(400)
          .send({ error: 'No email identity found for this user.' })
      }

      res.status(200).send({
        displayName: user.displayName,
        firstName: user.givenName,
        lastName: user.surname,
        azureUid: user.id,
        emailAddress: userEmailIdentity.issuerAssignedId,
      })
    } catch (error) {
      console.error(error)
      res.status(400).send(error)
    }
  })

  // Self-service only — isAuthorized() 403s unless :azureUid is the caller's own.
  userRouter.patch('/:azureUid/edit', isAuthorized(), async (req, res) => {
    const userId = req.params.azureUid

    try {
      const patchUserRes = await patchUser(userId, req.body)

      res.status(200).send(patchUserRes)
    } catch (error) {
      console.error(error)
      res.status(400).send(error)
    }
  })
  // Self-service only — isAuthorized() 403s unless :azureUid is the caller's own.
  userRouter.post('/:azureUid/logout', isAuthorized(), async (req, res) => {
    const userId = req.params.azureUid

    try {
      const logOutRes = await logOutUser(userId)
      console.log('🚀 ~ userRouter.post ~ logOutRes:', logOutRes)

      res.status(200).send(logOutRes)
    } catch (error) {
      console.error(error)
      res.status(400).send(error)
    }
  })

  // Leads-only — matches the mobile app's existing (client-side-only)
  // "Add New User" lead gate (Profile.tsx), now actually enforced server-side.
  userRouter.post('/create', requireLead(), async (req, res) => {
    const requestBody = req.body

    try {
      const createNewUserRes = await createNewUser(requestBody)

      res.status(200).send(createNewUserRes)
    } catch (error) {
      console.error(error)
      res.status(400).send(error)
    }
  })

  // Self-service only — isAuthorized() 403s unless :azureUid is the caller's own.
  userRouter.post(
    '/:azureUid/change-password',
    isAuthorized(),
    async (req, res) => {
      const userId = req.params.azureUid
      const credentialsObj = req.body

      try {
        const changeUserPasswordRes = await changeUserPassword(
          userId,
          credentialsObj,
        )
        console.log(
          '🚀 ~ userRouter.post ~ changeUserPasswordRes:',
          changeUserPasswordRes,
        )

        res.status(200).send(changeUserPasswordRes)
      } catch (error) {
        console.error(error)
        res.status(400).send(error)
      }
    },
  )
  // GET /user/
}
