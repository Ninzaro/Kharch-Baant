import React from 'react'
import { render } from '@testing-library/react'
import { describe, it, expect, beforeEach } from 'vitest'
import { BaseModal } from '../../../components/BaseModal'

// Mirrors App.tsx: group settings modal, then the delete confirm on top.
const Screen: React.FC<{ groupOpen: boolean; confirmOpen: boolean }> = ({ groupOpen, confirmOpen }) => (
  <>
    <BaseModal open={groupOpen} onClose={() => {}} title="Group settings">body</BaseModal>
    <BaseModal open={confirmOpen} onClose={() => {}} title="Delete group?">sure?</BaseModal>
  </>
)

beforeEach(() => {
  document.body.style.overflow = ''
})

describe('BaseModal scroll lock', () => {
  it('unlocks the page when two stacked modals close together (group delete)', () => {
    const { rerender } = render(<Screen groupOpen confirmOpen={false} />)
    rerender(<Screen groupOpen confirmOpen />)
    expect(document.body.style.overflow).toBe('hidden')
    rerender(<Screen groupOpen={false} confirmOpen={false} />)
    expect(document.body.style.overflow).toBe('')
  })

  it('keeps the page locked while another modal is still open', () => {
    const { rerender } = render(<Screen groupOpen confirmOpen />)
    rerender(<Screen groupOpen={false} confirmOpen />)
    expect(document.body.style.overflow).toBe('hidden')
    rerender(<Screen groupOpen={false} confirmOpen={false} />)
    expect(document.body.style.overflow).toBe('')
  })
})
